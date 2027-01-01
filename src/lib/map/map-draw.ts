// The world from above, drawn in the forged frame. Wizard wires M, the close, and the walk.
// This file only paints, and returns where a click lands. A dot uses the colour of that agent's sign.
// The one who needs him is ringed and named, with a line from him. A portal carries its world's name.

import { FORGED, drawForgedPanel, drawNineSlice, fillGoldText, forgedBorder, forgedFont, forgedImage } from '@/lib/ui-kit/forged-canvas'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

import { PARCHMENT_SHEET_URL } from '@/components/ui-kit/theme-tokens'

export const PARCHMENT_FRAME_URL = PARCHMENT_SHEET_URL

export interface MapThemePalette {
  style: MenuStyleId
  lightSurface: boolean
  titleColor: string
  footerColor: string
  groundFill: string
  groundStroke: string
  gridStroke: string
  tetherStroke: string
  closeBg: string
  closeBgHover: string
  closeBorder: string
  closeBorderHover: string
  closeX: string
  closeXHover: string
  portalStroke: string
  portalStrokeHover: string
  portalLabel: string
  portalLabelHover: string
  placeDiamond: string
  placeLabel: string
  playerLabel: string
  playerStroke: string
  playerStrokeHover: string
  agentLabel: string
  agentStroke: string
  agentStrokeHover: string
  agentDefaultFill: string
  youFill: string
  youStroke: string
  youLabel: string
  needsLine: string
  needsHaloOuter: string
  needsHaloInner: string
  needsChipBg: string
  needsChipText: string
  compassColor: string
  compassLine: string
  poolFill: string
  poolStroke: string
}

const MAP_PALETTES: Record<MenuStyleId, MapThemePalette> = {
  forged: {
    style: 'forged',
    lightSurface: false,
    titleColor: FORGED.gold,
    footerColor: FORGED.body,
    groundFill: 'rgba(120,92,58,0.28)',
    groundStroke: 'rgba(201,162,86,0.45)',
    gridStroke: 'rgba(241,220,168,0.12)',
    tetherStroke: 'rgba(241,220,168,0.35)',
    closeBg: 'rgba(28, 22, 16, 0.85)',
    closeBgHover: 'rgba(92, 42, 24, 0.92)',
    closeBorder: 'rgba(201,162,86,0.75)',
    closeBorderHover: '#fff3cf',
    closeX: '#f5d68a',
    closeXHover: '#f5d68a',
    portalStroke: '#c4a0ff',
    portalStrokeHover: '#fff3cf',
    portalLabel: '#d8c4ff',
    portalLabelHover: '#fff3cf',
    placeDiamond: 'rgba(241,220,168,0.7)',
    placeLabel: 'rgba(241,230,205,0.88)',
    playerLabel: '#f5ecd8',
    playerStroke: '#08090d',
    playerStrokeHover: '#fff3cf',
    agentLabel: 'rgba(241,230,205,0.92)',
    agentStroke: '#14100c',
    agentStrokeHover: '#fff3cf',
    agentDefaultFill: FORGED.gold,
    youFill: '#67e8f9',
    youStroke: '#08090d',
    youLabel: '#cffafe',
    needsLine: 'rgba(245,158,11,0.9)',
    needsHaloOuter: 'rgba(245,158,11,0.45)',
    needsHaloInner: '#f59e0b',
    needsChipBg: '#f59e0b',
    needsChipText: '#1b1410',
    compassColor: FORGED.gold,
    compassLine: 'rgba(241,220,168,0.7)',
    poolFill: 'rgba(56,140,160,0.55)',
    poolStroke: 'rgba(120,210,220,0.7)',
  },
  terminal: {
    style: 'terminal',
    lightSurface: false,
    titleColor: '#4ade80',
    footerColor: '#86efac',
    groundFill: 'rgba(6, 20, 11, 0.88)',
    groundStroke: 'rgba(34, 197, 94, 0.68)',
    gridStroke: 'rgba(34, 197, 94, 0.16)',
    tetherStroke: 'rgba(74, 222, 128, 0.45)',
    closeBg: '#07140c',
    closeBgHover: '#191406',
    closeBorder: '#22c55e',
    closeBorderHover: '#fbbf24',
    closeX: '#4ade80',
    closeXHover: '#fbbf24',
    portalStroke: '#fbbf24',
    portalStrokeHover: '#fef08a',
    portalLabel: '#fde68a',
    portalLabelHover: '#ffffff',
    placeDiamond: '#4ade80',
    placeLabel: '#b8f8c8',
    playerLabel: '#dcfce7',
    playerStroke: '#040a06',
    playerStrokeHover: '#fbbf24',
    agentLabel: '#dcfce7',
    agentStroke: '#040a06',
    agentStrokeHover: '#fbbf24',
    agentDefaultFill: '#4ade80',
    youFill: '#67e8f9',
    youStroke: '#040a06',
    youLabel: '#cffafe',
    needsLine: 'rgba(251,191,36,0.95)',
    needsHaloOuter: 'rgba(251,191,36,0.45)',
    needsHaloInner: '#fbbf24',
    needsChipBg: '#fbbf24',
    needsChipText: '#041108',
    compassColor: '#4ade80',
    compassLine: 'rgba(74, 222, 128, 0.78)',
    poolFill: 'rgba(16, 112, 92, 0.56)',
    poolStroke: 'rgba(74, 222, 128, 0.75)',
  },
  parchment: {
    style: 'parchment',
    lightSurface: true,
    titleColor: '#3f2308',
    footerColor: '#4a2d0c',
    groundFill: 'rgba(208, 183, 134, 0.44)',
    groundStroke: 'rgba(110, 74, 34, 0.65)',
    gridStroke: 'rgba(90, 58, 16, 0.22)',
    tetherStroke: 'rgba(90, 58, 16, 0.48)',
    closeBg: 'rgba(232, 211, 164, 0.94)',
    closeBgHover: 'rgba(155, 42, 28, 0.16)',
    closeBorder: '#6e4a22',
    closeBorderHover: '#7b1d14',
    closeX: '#7b1d14',
    closeXHover: '#5a110b',
    portalStroke: '#5b21b6',
    portalStrokeHover: '#9a3412',
    portalLabel: '#4c1d95',
    portalLabelHover: '#9a3412',
    placeDiamond: '#7c4d12',
    placeLabel: '#34230f',
    playerLabel: '#241608',
    playerStroke: '#34230f',
    playerStrokeHover: '#9a3412',
    agentLabel: '#241608',
    agentStroke: '#34230f',
    agentStrokeHover: '#9a3412',
    agentDefaultFill: '#9a3412',
    youFill: '#0369a1',
    youStroke: '#fff8e7',
    youLabel: '#0c4a6e',
    needsLine: 'rgba(180, 83, 9, 0.92)',
    needsHaloOuter: 'rgba(180, 83, 9, 0.38)',
    needsHaloInner: '#b45309',
    needsChipBg: '#b45309',
    needsChipText: '#fffbeb',
    compassColor: '#3f2308',
    compassLine: 'rgba(90, 58, 16, 0.72)',
    poolFill: 'rgba(14, 116, 144, 0.34)',
    poolStroke: 'rgba(14, 116, 144, 0.72)',
  },
  glass: {
    style: 'glass',
    lightSurface: false,
    titleColor: '#eef7ff',
    footerColor: 'rgba(220, 238, 255, 0.9)',
    groundFill: 'rgba(18, 34, 54, 0.58)',
    groundStroke: 'rgba(143, 211, 255, 0.36)',
    gridStroke: 'rgba(165, 220, 255, 0.14)',
    tetherStroke: 'rgba(165, 220, 255, 0.42)',
    closeBg: 'rgba(18, 34, 54, 0.88)',
    closeBgHover: 'rgba(56, 132, 196, 0.58)',
    closeBorder: 'rgba(165, 220, 255, 0.48)',
    closeBorderHover: '#ffffff',
    closeX: '#eef7ff',
    closeXHover: '#ffffff',
    portalStroke: '#c4b5fd',
    portalStrokeHover: '#ffffff',
    portalLabel: '#e9d5ff',
    portalLabelHover: '#ffffff',
    placeDiamond: '#8fd3ff',
    placeLabel: '#e0f2fe',
    playerLabel: '#f0f9ff',
    playerStroke: '#040912',
    playerStrokeHover: '#ffffff',
    agentLabel: '#f0f9ff',
    agentStroke: '#040912',
    agentStrokeHover: '#ffffff',
    agentDefaultFill: '#8fd3ff',
    youFill: '#38bdf8',
    youStroke: '#040912',
    youLabel: '#e0f2fe',
    needsLine: 'rgba(245,158,11,0.94)',
    needsHaloOuter: 'rgba(245,158,11,0.45)',
    needsHaloInner: '#f59e0b',
    needsChipBg: '#f59e0b',
    needsChipText: '#0b1220',
    compassColor: '#b8e3ff',
    compassLine: 'rgba(165, 220, 255, 0.72)',
    poolFill: 'rgba(56, 189, 248, 0.36)',
    poolStroke: 'rgba(125, 211, 252, 0.75)',
  },
}

export function getMapThemePalette(style?: MenuStyleId): MapThemePalette {
  return MAP_PALETTES[style ?? 'forged'] ?? MAP_PALETTES.forged
}

function fillMapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  u: number,
  color: string,
  palette: MapThemePalette,
): void {
  if (palette.style === 'forged') {
    fillGoldText(ctx, text, x, y, u, color)
    return
  }
  ctx.save()
  if (palette.lightSurface) {
    ctx.shadowColor = 'rgba(255, 248, 226, 0.9)'
    ctx.shadowOffsetY = 0
    ctx.shadowBlur = 3 * u
  } else {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)'
    ctx.shadowOffsetY = 1.4 * u
    ctx.shadowBlur = 3 * u
  }
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
  ctx.restore()
}

function drawMapPanel(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  u: number,
  palette: MapThemePalette,
): { x: number; y: number; w: number; h: number } {
  if (palette.style === 'forged') {
    return drawForgedPanel(ctx, 0, 0, width, height, u, { wash: 0.9, tone: 'bronze' })
  }
  const box = contentBox(width, height, u)
  if (palette.style === 'parchment') {
    const mx = 6 * u
    const my = 8 * u
    const pw = width - mx * 2
    const ph = height - my * 2
    const img = forgedImage(PARCHMENT_FRAME_URL)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(mx, my, pw, ph, 6 * u)
    ctx.clip()
    const g = ctx.createLinearGradient(0, my, 0, my + ph)
    g.addColorStop(0, '#ecdcba')
    g.addColorStop(0.5, '#e2cd9f')
    g.addColorStop(1, '#d7be89')
    ctx.fillStyle = g
    ctx.fillRect(mx, my, pw, ph)
    if (img && typeof ctx.createPattern === 'function') {
      const pat = ctx.createPattern(img, 'repeat')
      if (pat) {
        ctx.fillStyle = pat
        ctx.fillRect(mx, my, pw, ph)
      }
    } else if (img) {
      ctx.drawImage(img, mx, my, pw, ph)
    }
    // Warm edge darkening near top & bottom scroll borders (no green or coloured vertical bars).
    const edgeGrad = ctx.createLinearGradient(0, my, 0, my + ph)
    edgeGrad.addColorStop(0, 'rgba(84, 46, 16, 0.28)')
    edgeGrad.addColorStop(0.1, 'rgba(110, 66, 26, 0.08)')
    edgeGrad.addColorStop(0.24, 'rgba(0, 0, 0, 0)')
    edgeGrad.addColorStop(0.76, 'rgba(0, 0, 0, 0)')
    edgeGrad.addColorStop(0.9, 'rgba(110, 66, 26, 0.1)')
    edgeGrad.addColorStop(1, 'rgba(80, 44, 14, 0.3)')
    ctx.fillStyle = edgeGrad
    ctx.fillRect(mx, my, pw, ph)
    // Top & bottom walnut scroll bars + inner gold hairlines.
    const barH = Math.max(4, 7 * u)
    ctx.fillStyle = '#5c3818'
    ctx.fillRect(mx, my, pw, barH)
    ctx.fillRect(mx, my + ph - barH, pw, barH)
    ctx.fillStyle = 'rgba(218, 178, 96, 0.78)'
    ctx.fillRect(mx, my + barH, pw, Math.max(1.5, 2 * u))
    ctx.fillRect(mx, my + ph - barH - Math.max(1.5, 2 * u), pw, Math.max(1.5, 2 * u))
    ctx.restore()
    // Subtle neutral paper side edge only.
    ctx.save()
    ctx.strokeStyle = 'rgba(107, 68, 35, 0.38)'
    ctx.lineWidth = Math.max(1, 1.5 * u)
    ctx.beginPath()
    ctx.roundRect(mx, my, pw, ph, 6 * u)
    ctx.stroke()
    ctx.restore()
    return box
  }
  if (palette.style === 'terminal') {
    const mx = 6 * u
    const my = 8 * u
    const pw = width - mx * 2
    const ph = height - my * 2
    ctx.save()
    ctx.fillStyle = '#050b07'
    ctx.fillRect(mx, my, pw, ph)
    // Subtle horizontal scanlines on the map frame.
    ctx.fillStyle = 'rgba(34, 197, 94, 0.045)'
    const step = Math.max(3, Math.round(4 * u))
    for (let y = my + 2; y < my + ph; y += step) ctx.fillRect(mx, y, pw, 1)
    ctx.lineWidth = Math.max(2, 2.2 * u)
    ctx.strokeStyle = '#22c55e'
    ctx.strokeRect(mx, my, pw, ph)
    ctx.lineWidth = Math.max(1, 1.2 * u)
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.32)'
    ctx.strokeRect(mx + 6 * u, my + 6 * u, pw - 12 * u, ph - 12 * u)
    ctx.restore()
    return box
  }
  // Glass: frosted translucent midnight-slate surface with crisp ice-blue specular rim
  const mx = 6 * u
  const my = 8 * u
  const pw = width - mx * 2
  const ph = height - my * 2
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(mx, my, pw, ph, 16 * u)
  const g = ctx.createLinearGradient(0, my, 0, my + ph)
  g.addColorStop(0, 'rgba(11, 20, 34, 0.86)')
  g.addColorStop(1, 'rgba(6, 12, 22, 0.90)')
  ctx.fillStyle = g
  ctx.fill()
  // Soft top specular glass sheen
  const sheen = ctx.createLinearGradient(0, my, 0, my + ph * 0.28)
  sheen.addColorStop(0, 'rgba(180, 225, 255, 0.12)')
  sheen.addColorStop(1, 'rgba(180, 225, 255, 0)')
  ctx.fillStyle = sheen
  ctx.fill()
  ctx.lineWidth = Math.max(1.5, 1.8 * u)
  ctx.strokeStyle = 'rgba(165, 220, 255, 0.46)'
  ctx.stroke()
  ctx.beginPath()
  ctx.roundRect(mx + 2 * u, my + 2 * u, pw - 4 * u, ph - 4 * u, 14 * u)
  ctx.lineWidth = Math.max(1, u)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.stroke()
  ctx.restore()
  return box
}

export const MAP_SIZE = { width: 1600, height: 1200 } as const

export interface MapAgent {
  id: string
  name: string
  x: number
  z: number
  /** The colour of the sign over this agent's head. */
  color: string
}

export interface MapPlace {
  id: string
  name: string
  x: number
  z: number
  kind: 'place' | 'portal'
}

export interface MapPlayer {
  id: string
  name: string
  x: number
  z: number
  color: string
}

export interface WorldMapState {
  title?: string
  you: { x: number; z: number; /** Radians from north (+z). 0 faces up the map. */ facing?: number }
  agents: MapAgent[]
  /** Other live players in an online world or room. */
  players?: MapPlayer[]
  places: MapPlace[]
  /** The agent that needs him. */
  needsId?: string | null
  hover?: string | null
  /** Touch/phone phrasing and larger separation for finger taps. */
  touch?: boolean
  /** Minimum separation between interactive markers in canvas pixels (e.g. 44 CSS px projected to canvas). */
  minTapCanvasPx?: number
  /** Active Oasis UI kit style (defaults to 'forged'). */
  style?: MenuStyleId
}

export interface MapHit { id: string; x: number; y: number; w: number; h: number }

export interface PlacedMapLabel { id: string; text: string; fontPx: number; x: number; y: number; w: number; h: number }

export interface MapFrame { k: number; cx: number; cz: number }

const agentId = (id: string) => `agent:${id}`
const playerId = (id: string) => `player:${id}`
const placeId = (id: string) => `place:${id}`
export const MAP_CLOSE_HIT_ID = 'close'

function finite(n: number): boolean {
  return Number.isFinite(n)
}

/** World metres to canvas pixels. +x is right. +z (north) is up. */
export function projectMap(frame: MapFrame, x: number, z: number): { x: number; y: number } {
  return { x: frame.cx + frame.k * x, y: frame.cz - frame.k * z }
}

/** The tip of his arrow. Facing 0 points north, up the canvas. */
export function mapYouTip(frame: MapFrame, you: WorldMapState['you'], length: number): { x: number; y: number } {
  const origin = projectMap(frame, finite(you.x) ? you.x : 0, finite(you.z) ? you.z : 0)
  const facing = finite(you.facing ?? 0) ? (you.facing ?? 0) : 0
  return { x: origin.x + Math.sin(facing) * length, y: origin.y - Math.cos(facing) * length }
}

function contentBox(width: number, height: number, u: number): { x: number; y: number; w: number; h: number } {
  const [top, right, bottom, left] = forgedBorder(u)
  const pad = 14 * u
  return {
    x: left + pad,
    y: top + pad * 0.6,
    w: width - left - right - pad * 2,
    h: height - top - bottom - pad * 1.2,
  }
}

function pointsOf(state: WorldMapState): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = []
  if (finite(state.you.x) && finite(state.you.z)) out.push({ x: state.you.x, z: state.you.z })
  for (const agent of state.agents) if (finite(agent.x) && finite(agent.z)) out.push(agent)
  for (const player of state.players ?? []) if (finite(player.x) && finite(player.z)) out.push(player)
  for (const place of state.places) if (finite(place.x) && finite(place.z)) out.push(place)
  return out
}

/** Fit every point into the map area, with a margin, and a floor so one point does not fill the page. */
export function fitMap(state: WorldMapState, area: { x: number; y: number; w: number; h: number }): MapFrame {
  const points = pointsOf(state)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const point of points) {
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minZ = Math.min(minZ, point.z)
    maxZ = Math.max(maxZ, point.z)
  }
  if (!points.length) { minX = -20; maxX = 20; minZ = -20; maxZ = 20 }
  const margin = 8
  minX -= margin
  maxX += margin
  minZ -= margin
  maxZ += margin
  if (maxX - minX < 24) { const mid = (minX + maxX) / 2; minX = mid - 12; maxX = mid + 12 }
  if (maxZ - minZ < 24) { const mid = (minZ + maxZ) / 2; minZ = mid - 12; maxZ = mid + 12 }
  const k = Math.min(area.w / (maxX - minX), area.h / (maxZ - minZ))
  return {
    k,
    cx: area.x + area.w / 2 - k * (minX + maxX) / 2,
    cz: area.y + area.h / 2 + k * (minZ + maxZ) / 2,
  }
}

function square(cx: number, cy: number, radius: number, id: string): MapHit {
  return { id, x: cx - radius, y: cy - radius, w: radius * 2, h: radius * 2 }
}

export interface MapLayout {
  frame: MapFrame
  area: { x: number; y: number; w: number; h: number }
  hits: MapHit[]
  /** Drawn canvas coordinates per hit id (separated when two markers would overlap a 44 px tap target). */
  positions: Map<string, { x: number; y: number; rawX: number; rawY: number }>
  closeRect: MapHit
}

/**
 * Gently separate markers whose centers lie closer than `minDist` canvas pixels so every marker keeps
 * a full >= 44 CSS px tap zone even when two stand right next to each other.
 */
function separatePositions(
  items: Array<{ id: string; x: number; y: number; rawX: number; rawY: number }>,
  minDist: number,
  area: { x: number; y: number; w: number; h: number },
  pad: { x: number; top: number; bottom: number },
): void {
  if (!(minDist > 1) || items.length < 2) return
  const minX = area.x + pad.x
  const maxX = area.x + area.w - pad.x
  const minY = area.y + pad.top
  const maxY = area.y + area.h - pad.bottom
  for (let pass = 0; pass < 14; pass++) {
    let moved = false
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i]
        const b = items[j]
        let dx = b.x - a.x
        let dy = b.y - a.y
        let dist = Math.hypot(dx, dy)
        if (dist >= minDist - 0.5) continue
        if (dist < 0.001) {
          // Exact overlap: deterministic angle from pair index so they never stack identically.
          const angle = ((i * 7 + j * 13) % 12) * (Math.PI / 6)
          dx = Math.cos(angle)
          dy = Math.sin(angle)
          dist = 1
        }
        const push = (minDist - dist) / 2 + 0.25
        const ux = dx / dist
        const uy = dy / dist
        a.x = Math.min(maxX, Math.max(minX, a.x - ux * push))
        a.y = Math.min(maxY, Math.max(minY, a.y - uy * push))
        b.x = Math.min(maxX, Math.max(minX, b.x + ux * push))
        b.y = Math.min(maxY, Math.max(minY, b.y + uy * push))
        moved = true
      }
    }
    if (!moved) break
  }
}

function phoneSizing(state: Pick<WorldMapState, 'touch' | 'minTapCanvasPx'>, width: number): {
  isPhone: boolean
  cssPx: number
  u: number
  headerH: number
  footerH: number
} {
  if (!state.touch) {
    const u = width / 800
    return { isPhone: false, cssPx: 0, u, headerH: 58 * u, footerH: 38 * u }
  }
  const cssPx = state.minTapCanvasPx && state.minTapCanvasPx > 0 ? state.minTapCanvasPx / 44 : Math.max(1, width / 360)
  const u = Math.max(0.85, 0.52 * cssPx)
  return {
    isPhone: true,
    cssPx,
    u,
    headerH: Math.round(48 * cssPx),
    footerH: Math.round(26 * cssPx),
  }
}

/** Where each dot and place sits. The same rectangles drawWorldMap returns. */
export function mapLayout(state: WorldMapState, width: number, height: number): MapLayout {
  const { isPhone, cssPx, u, headerH, footerH } = phoneSizing(state, width)
  const box = contentBox(width, height, u)
  const area = { x: box.x, y: box.y + headerH, w: box.w, h: Math.max(40 * u, box.h - headerH - footerH) }
  const ls = mapLabelScale(state)
  const ms = 1 + (ls - 1) * 0.45
  // Keep every portal arch (including upper-edge portals) comfortably inside `area` so nothing is ever clipped.
  const padX = isPhone ? Math.min(20 * cssPx, area.w * 0.1) : Math.min(28 * u * ms, area.w * 0.1)
  const padTop = isPhone ? Math.min(24 * cssPx, area.h * 0.12) : Math.min(34 * u * ms, area.h * 0.14)
  const padBottom = isPhone ? Math.min(20 * cssPx, area.h * 0.1) : Math.min(26 * u * ms, area.h * 0.12)
  const innerArea = {
    x: area.x + padX,
    y: area.y + padTop,
    w: Math.max(20 * u, area.w - padX * 2),
    h: Math.max(20 * u, area.h - padTop - padBottom),
  }
  const frame = fitMap(state, innerArea)
  const minTap = Number.isFinite(state.minTapCanvasPx) && (state.minTapCanvasPx ?? 0) > 0
    ? (state.minTapCanvasPx as number)
    : isPhone ? 44 * cssPx : 0
  const minHalf = minTap / 2

  const items: Array<{ id: string; x: number; y: number; rawX: number; rawY: number; radius: number }> = []
  for (const place of state.places) {
    if (!finite(place.x) || !finite(place.z)) continue
    const at = projectMap(frame, place.x, place.z)
    const radius = Math.max(isPhone ? (place.kind === 'portal' ? 14 : 10) * cssPx : (place.kind === 'portal' ? 16 : 10) * u, minHalf)
    items.push({ id: placeId(place.id), x: at.x, y: at.y, rawX: at.x, rawY: at.y, radius })
  }
  for (const player of state.players ?? []) {
    if (!finite(player.x) || !finite(player.z)) continue
    const at = projectMap(frame, player.x, player.z)
    const radius = Math.max(isPhone ? 12 * cssPx : 14 * u, minHalf)
    items.push({ id: playerId(player.id), x: at.x, y: at.y, rawX: at.x, rawY: at.y, radius })
  }
  for (const agent of state.agents) {
    if (!finite(agent.x) || !finite(agent.z)) continue
    const at = projectMap(frame, agent.x, agent.z)
    const radius = Math.max(isPhone ? (agent.id === state.needsId ? 18 : 11) * cssPx : (agent.id === state.needsId ? 22 : 12) * u, minHalf)
    items.push({ id: agentId(agent.id), x: at.x, y: at.y, rawX: at.x, rawY: at.y, radius })
  }

  // Only separate when caller requests a minimum tap target (e.g. phone/touch or explicit >=44px screen budget).
  if (minTap > 0) {
    // Cap separation at a sensible fraction of the map width when very crowded so dots stay legible.
    const maxFeasible = Math.min(minTap, Math.sqrt((area.w * area.h) / Math.max(1, items.length * 1.4)))
    separatePositions(items, maxFeasible, area, { x: padX, top: padTop, bottom: padBottom })
  }

  const hits: MapHit[] = []
  const positions = new Map<string, { x: number; y: number; rawX: number; rawY: number }>()
  for (const item of items) {
    positions.set(item.id, { x: item.x, y: item.y, rawX: item.rawX, rawY: item.rawY })
    hits.push(square(item.x, item.y, item.radius, item.id))
  }

  const closeSize = isPhone ? Math.max(44 * cssPx, minTap) : Math.max(36 * u, minTap)
  const closeRect: MapHit = {
    id: MAP_CLOSE_HIT_ID,
    x: box.x + box.w - closeSize,
    y: isPhone ? box.y + Math.max(0, (headerH - closeSize) / 2) : box.y,
    w: closeSize,
    h: closeSize,
  }
  hits.push(closeRect)
  return { frame, area, hits, positions, closeRect }
}

/** The pressable thing at a canvas point, or null. A later marker wins when two overlap. */
export function mapHitAt(hits: readonly MapHit[], x: number, y: number): string | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i]
    if (x >= hit.x && x < hit.x + hit.w && y >= hit.y && y < hit.y + hit.h) return hit.id
  }
  return null
}

function roundedGround(
  ctx: CanvasRenderingContext2D,
  area: { x: number; y: number; w: number; h: number },
  u: number,
  palette: MapThemePalette,
): void {
  const inset = 8 * u
  const x = area.x + inset
  const y = area.y + inset
  const w = area.w - inset * 2
  const h = area.h - inset * 2
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 18 * u)
  ctx.fillStyle = palette.groundFill
  ctx.fill()
  ctx.strokeStyle = palette.groundStroke
  ctx.lineWidth = Math.max(1, u)
  ctx.stroke()
}

/** Lines stay at least this many canvas pixels apart, and a span never draws more than the cap. */
export const GRID_MIN_PX = 28
export const GRID_LINE_CAP = 32

/** World-unit step. At least 10 m on a close map, wider when a far marker would pack the lines. */
export function gridStep(spanWorld: number, spanPx: number, minPx = GRID_MIN_PX, cap = GRID_LINE_CAP): number {
  const span = Math.max(Math.abs(spanWorld), 1)
  const px = Math.max(spanPx, 1)
  const raw = Math.max(10, (minPx * span) / px, span / Math.max(1, cap))
  const exp = 10 ** Math.floor(Math.log10(raw))
  const base = raw / exp
  const nice = base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10
  return nice * exp
}

/** The grid values across [min, max], never more than cap. */
export function gridStops(min: number, max: number, step: number, cap = GRID_LINE_CAP): number[] {
  if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max) || max < min) return []
  const start = Math.ceil(min / step - 1e-9) * step
  const stops: number[] = []
  for (let value = start; value <= max + step * 1e-6 && stops.length < cap; value += step) stops.push(value)
  return stops
}

export function mapGridStops(frame: MapFrame, area: { x: number; y: number; w: number; h: number }): { xs: number[]; zs: number[] } {
  const minX = (area.x - frame.cx) / frame.k
  const maxX = (area.x + area.w - frame.cx) / frame.k
  const maxZ = (frame.cz - area.y) / frame.k
  const minZ = (frame.cz - (area.y + area.h)) / frame.k
  return {
    xs: gridStops(minX, maxX, gridStep(maxX - minX, area.w)),
    zs: gridStops(minZ, maxZ, gridStep(maxZ - minZ, area.h)),
  }
}

function grid(
  ctx: CanvasRenderingContext2D,
  frame: MapFrame,
  area: { x: number; y: number; w: number; h: number },
  palette: MapThemePalette,
): void {
  const minX = (area.x - frame.cx) / frame.k
  const maxZ = (frame.cz - area.y) / frame.k
  const minZ = (frame.cz - (area.y + area.h)) / frame.k
  const { xs, zs } = mapGridStops(frame, area)
  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()
  ctx.strokeStyle = palette.gridStroke
  ctx.lineWidth = 1
  for (const x of xs) {
    const a = projectMap(frame, x, minZ)
    const b = projectMap(frame, x, maxZ)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  for (const z of zs) {
    const a = projectMap(frame, minX, z)
    const b = projectMap(frame, (area.x + area.w - frame.cx) / frame.k, z)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * Scale map labels and markers up on compact phone viewports so names remain legible (>= 11 CSS px)
 * when the 1600 px canvas fits into a ~360-390 px screen. Desktop stays 1x.
 */
export function mapLabelScale(state: Pick<WorldMapState, 'touch' | 'minTapCanvasPx'>): number {
  if (!state.touch && !(state.minTapCanvasPx && state.minTapCanvasPx > 110)) return 1
  const minTap = state.minTapCanvasPx && state.minTapCanvasPx > 0 ? state.minTapCanvasPx : 180
  return Math.max(1, Math.min(2.2, minTap / 92))
}

function clampLabelX(ctx: CanvasRenderingContext2D, text: string, x: number, area: { x: number; w: number }, pad: number): number {
  const half = ctx.measureText(text).width / 2
  const minX = area.x + pad + half
  const maxX = area.x + area.w - pad - half
  if (minX >= maxX) return area.x + area.w / 2
  return Math.min(Math.max(x, minX), maxX)
}

interface LabelBox { x: number; y: number; w: number; h: number }

function boxOverlapArea(a: LabelBox, b: LabelBox): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return ox * oy
}

/** Original 4-position label placement used by the unchanged desktop drawing path. */
function placeDesktopMarkerLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: { x: number; y: number },
  fontPx: number,
  clearance: number,
  area: { x: number; y: number; w: number; h: number },
  pad: number,
  placed: LabelBox[],
  requireClear = false,
): { x: number; y: number; baseline: 'bottom' | 'top' | 'middle'; align: 'center' | 'left' | 'right'; box: LabelBox; overlap: number } | null {
  const tw = ctx.measureText(text).width
  const w = tw + pad
  const h = fontPx * 1.15
  const cx = clampLabelX(ctx, text, at.x, area, pad)
  const aboveBottom = at.y - clearance
  const belowTop = at.y + clearance
  const canAbove = aboveBottom - h >= area.y + pad * 0.5
  const canBelow = belowTop + h <= area.y + area.h - pad * 0.5

  const candidates: Array<{ x: number; y: number; baseline: 'bottom' | 'top' | 'middle'; align: 'center' | 'left' | 'right'; box: LabelBox }> = []
  if (canAbove) {
    candidates.push({
      x: cx,
      y: aboveBottom,
      baseline: 'bottom',
      align: 'center',
      box: { x: cx - w / 2, y: aboveBottom - h, w, h },
    })
  }
  if (canBelow) {
    candidates.push({
      x: cx,
      y: belowTop,
      baseline: 'top',
      align: 'center',
      box: { x: cx - w / 2, y: belowTop, w, h },
    })
  }
  const rightX = at.x + clearance * 1.15
  if (rightX + tw + pad <= area.x + area.w) {
    const my = Math.min(Math.max(at.y, area.y + pad + h / 2), area.y + area.h - pad - h / 2)
    candidates.push({
      x: rightX,
      y: my,
      baseline: 'middle',
      align: 'left',
      box: { x: rightX, y: my - h / 2, w, h },
    })
  }
  const leftX = at.x - clearance * 1.15
  if (leftX - tw - pad >= area.x) {
    const my = Math.min(Math.max(at.y, area.y + pad + h / 2), area.y + area.h - pad - h / 2)
    candidates.push({
      x: leftX,
      y: my,
      baseline: 'middle',
      align: 'right',
      box: { x: leftX - w, y: my - h / 2, w, h },
    })
  }
  if (!candidates.length) {
    const y = Math.min(Math.max(aboveBottom, area.y + pad + h), area.y + area.h - pad)
    candidates.push({ x: cx, y, baseline: 'bottom', align: 'center', box: { x: cx - w / 2, y: y - h, w, h } })
  }

  let best = candidates[0]
  let bestOverlap = Infinity
  let bestScore = Infinity
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    let overlap = 0
    for (const prev of placed) overlap += boxOverlapArea(cand.box, prev)
    const score = overlap + i * 0.01
    if (score < bestScore) {
      bestScore = score
      bestOverlap = overlap
      best = cand
    }
  }
  if (requireClear && bestOverlap > 0) return null
  placed.push(best.box)
  return { x: best.x, y: best.y, baseline: best.baseline, align: best.align, box: best.box, overlap: bestOverlap }
}

/**
 * Phone label placement: tries 8 cardinal + diagonal positions inside `area` so labels move clear
 * of YOU, the attention badge, and earlier labels on crowded hubs (14 portals, 8 visitors). When
 * `requireClear` is true and every candidate would still collide with another label, returns null.
 */
function placeMarkerLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: { x: number; y: number },
  fontPx: number,
  clearance: number,
  area: { x: number; y: number; w: number; h: number },
  pad: number,
  placedLabels: LabelBox[],
  iconBoxes: LabelBox[],
  requireClear = false,
  allowStepNudge = false,
): { x: number; y: number; baseline: 'bottom' | 'top' | 'middle'; align: 'center' | 'left' | 'right'; box: LabelBox; overlap: number } | null {
  const tw = ctx.measureText(text).width
  const w = tw + pad * 0.6
  const h = fontPx * 1.18
  const minLeft = area.x + pad * 0.5
  const maxRight = area.x + area.w - pad * 0.5
  const minTop = area.y + pad * 0.5
  const maxBottom = area.y + area.h - pad * 0.5
  const clampCenterX = (x: number) => {
    const lo = minLeft + w / 2
    const hi = maxRight - w / 2
    return lo >= hi ? area.x + area.w / 2 : Math.min(Math.max(x, lo), hi)
  }

  const aboveBottom = at.y - clearance
  const belowTop = at.y + clearance
  const canAbove = aboveBottom - h >= minTop
  const canBelow = belowTop + h <= maxBottom
  const cx = clampCenterX(at.x)
  const midY = Math.min(Math.max(at.y, minTop + h / 2), maxBottom - h / 2)
  const shiftX = Math.max(clearance * 1.1, w * 0.36)

  const candidates: Array<{ x: number; y: number; baseline: 'bottom' | 'top' | 'middle'; align: 'center' | 'left' | 'right'; box: LabelBox }> = []
  if (canAbove) {
    candidates.push({ x: cx, y: aboveBottom, baseline: 'bottom', align: 'center', box: { x: cx - w / 2, y: aboveBottom - h, w, h } })
  }
  if (canBelow) {
    candidates.push({ x: cx, y: belowTop, baseline: 'top', align: 'center', box: { x: cx - w / 2, y: belowTop, w, h } })
  }
  const rightX = at.x + clearance * 1.15
  if (rightX + w <= maxRight) {
    candidates.push({ x: rightX, y: midY, baseline: 'middle', align: 'left', box: { x: rightX, y: midY - h / 2, w, h } })
  }
  const leftX = at.x - clearance * 1.15
  if (leftX - w >= minLeft) {
    candidates.push({ x: leftX, y: midY, baseline: 'middle', align: 'right', box: { x: leftX - w, y: midY - h / 2, w, h } })
  }
  // Diagonal nudges help dense rings (14 portals / 8 visitors) find clear space without thinning prematurely.
  for (const sx of [shiftX, -shiftX]) {
    const dx = clampCenterX(at.x + sx)
    if (canAbove) {
      candidates.push({ x: dx, y: aboveBottom, baseline: 'bottom', align: 'center', box: { x: dx - w / 2, y: aboveBottom - h, w, h } })
    }
    if (canBelow) {
      candidates.push({ x: dx, y: belowTop, baseline: 'top', align: 'center', box: { x: dx - w / 2, y: belowTop, w, h } })
    }
  }
  if (allowStepNudge) {
    // Upright phones wrap/offset portal labels for arch clearance; give nearby visitor/agent labels
    // gentle stepped nudges so crowded hubs do not lose visitor names when a portal label shifts.
    for (const stepY of [clearance * 1.1, clearance * 2.2, clearance * 3.2]) {
      for (const dx of [cx, clampCenterX(at.x + shiftX), clampCenterX(at.x - shiftX), clampCenterX(at.x + shiftX * 1.5), clampCenterX(at.x - shiftX * 1.5)]) {
        if (aboveBottom - stepY - h >= minTop) {
          candidates.push({ x: dx, y: aboveBottom - stepY, baseline: 'bottom', align: 'center', box: { x: dx - w / 2, y: aboveBottom - stepY - h, w, h } })
        }
        if (belowTop + stepY + h <= maxBottom) {
          candidates.push({ x: dx, y: belowTop + stepY, baseline: 'top', align: 'center', box: { x: dx - w / 2, y: belowTop + stepY, w, h } })
        }
      }
      for (const sy of [-stepY, stepY]) {
        const ny = midY + sy
        if (ny - h / 2 >= minTop && ny + h / 2 <= maxBottom) {
          if (rightX + w <= maxRight) {
            candidates.push({ x: rightX, y: ny, baseline: 'middle', align: 'left', box: { x: rightX, y: ny - h / 2, w, h } })
          }
          if (leftX - w >= minLeft) {
            candidates.push({ x: leftX, y: ny, baseline: 'middle', align: 'right', box: { x: leftX - w, y: ny - h / 2, w, h } })
          }
        }
      }
    }
  }
  if (!candidates.length) {
    const y = Math.min(Math.max(aboveBottom, minTop + h), maxBottom)
    candidates.push({ x: cx, y, baseline: 'bottom', align: 'center', box: { x: cx - w / 2, y: y - h, w, h } })
  }

  let best = candidates[0]
  let bestLabelOverlap = Infinity
  let bestScore = Infinity
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    let labelOverlap = 0
    for (const prev of placedLabels) labelOverlap += boxOverlapArea(cand.box, prev)
    let iconOverlap = 0
    for (const icon of iconBoxes) iconOverlap += boxOverlapArea(cand.box, icon)
    // Strictly avoid label-on-label overlap first, then avoid covering nearby icons, then prefer cardinal spots.
    const score = labelOverlap * 100 + iconOverlap + i * 0.01
    if (score < bestScore) {
      bestScore = score
      bestLabelOverlap = labelOverlap
      best = cand
    }
  }
  if (requireClear && bestLabelOverlap > 0) return null
  placedLabels.push(best.box)
  return { x: best.x, y: best.y, baseline: best.baseline, align: best.align, box: best.box, overlap: bestLabelOverlap }
}

/** Nearest `count` portals to `state.you` (plus the currently hovered/touched portal, if any). */
export function nearestPortalIds(state: Pick<WorldMapState, 'you' | 'places' | 'hover'>, count = 5): Set<string> {
  const youX = finite(state.you.x) ? state.you.x : 0
  const youZ = finite(state.you.z) ? state.you.z : 0
  const portals = state.places
    .filter(p => p.kind === 'portal' && finite(p.x) && finite(p.z))
    .map(p => ({ id: placeId(p.id), dist: Math.hypot(p.x - youX, p.z - youZ) }))
    .sort((a, b) => a.dist - b.dist)
  const keep = new Set(portals.slice(0, count).map(p => p.id))
  if (state.hover && state.hover.startsWith('place:')) keep.add(state.hover)
  return keep
}

function compactMapLabel(name: string, maxChars: number): string {
  if (name.length <= maxChars) return name
  return `${name.slice(0, Math.max(4, maxChars - 1)).trimEnd()}…`
}

function fitLineWithEllipsis(measureWidth: (s: string) => number, text: string, maxWidth: number): string {
  if (!(maxWidth > 0) || measureWidth(text) <= maxWidth) return text
  let lo = 1
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measureWidth(`${text.slice(0, mid).trimEnd()}…`) <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return `${text.slice(0, Math.max(1, lo)).trimEnd()}…`
}

/**
 * Wraps a portal name onto at most two balanced lines for narrow upright phone maps so long
 * names stay compact and leave clear air to nearby arches.
 */
export function wrapUprightPortalLabel(
  measureWidth: (s: string) => number,
  text: string,
  maxWidth: number,
): { lines: string[]; width: number; overflow: boolean } {
  const clean = text.trim().replace(/\s+/g, ' ')
  if (!clean) return { lines: [''], width: 0, overflow: false }
  const singleW = measureWidth(clean)
  if (!(maxWidth > 0) || singleW <= maxWidth) {
    return { lines: [clean], width: singleW, overflow: false }
  }
  const words = clean.split(' ')
  if (words.length >= 2) {
    let bestLines: [string, string] = [words[0], words.slice(1).join(' ')]
    let bestMax = Infinity
    let bestDiff = Infinity
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ')
      const b = words.slice(i).join(' ')
      const wa = measureWidth(a)
      const wb = measureWidth(b)
      const maxW = Math.max(wa, wb)
      const diff = Math.abs(wa - wb)
      if (maxW < bestMax - 0.5 || (Math.abs(maxW - bestMax) <= 0.5 && diff < bestDiff)) {
        bestMax = maxW
        bestDiff = diff
        bestLines = [a, b]
      }
    }
    return { lines: bestLines, width: bestMax, overflow: bestMax > maxWidth }
  }
  return { lines: [clean], width: singleW, overflow: true }
}

/** The Needs chip, flipped to the left when the right edge would cut it, and kept inside the map. */
export function needsChipRect(
  at: { x: number; y: number },
  labelWidth: number,
  u: number,
  area: { x: number; y: number; w: number; h: number },
  scale = 1,
): { x: number; y: number; w: number; h: number } {
  const pad = 4 * u
  const w = Math.min(Math.max(24 * u * scale, labelWidth + 16 * u * scale), Math.max(24 * u, area.w - pad * 2))
  const h = 24 * u * scale
  let x = at.x + 20 * u * scale
  let y = at.y - (10 + 24 * scale) * u
  if (x + w > area.x + area.w - pad) x = at.x - 20 * u * scale - w
  x = Math.min(Math.max(x, area.x + pad), area.x + area.w - pad - w)
  y = Math.min(Math.max(y, area.y + pad), area.y + area.h - pad - h)
  return { x, y, w, h }
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fill()
}

function portalArch(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, Math.PI, 0)
  ctx.moveTo(x - r, y)
  ctx.lineTo(x - r, y + r * 0.7)
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + r, y + r * 0.7)
  ctx.stroke()
}

function fitHeaderTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!(maxWidth > 0) || ctx.measureText(text).width <= maxWidth) return text
  let lo = 1
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return `${text.slice(0, Math.max(1, lo)).trimEnd()}…`
}

function youArrow(
  ctx: CanvasRenderingContext2D,
  frame: MapFrame,
  you: WorldMapState['you'],
  u: number,
  labelFontPx: number,
  arrowScale: number,
  area: { x: number; y: number; w: number; h: number },
  pad: number,
  palette: MapThemePalette,
): PlacedMapLabel {
  const origin = projectMap(frame, finite(you.x) ? you.x : 0, finite(you.z) ? you.z : 0)
  const tip = mapYouTip(frame, you, 16 * arrowScale)
  const facing = finite(you.facing ?? 0) ? (you.facing ?? 0) : 0
  const back = 10 * arrowScale
  const left = { x: origin.x + Math.sin(facing + 2.4) * back, y: origin.y - Math.cos(facing + 2.4) * back }
  const right = { x: origin.x + Math.sin(facing - 2.4) * back, y: origin.y - Math.cos(facing - 2.4) * back }
  const notch = { x: origin.x - Math.sin(facing) * 4 * arrowScale, y: origin.y + Math.cos(facing) * 4 * arrowScale }
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(right.x, right.y)
  ctx.lineTo(notch.x, notch.y)
  ctx.lineTo(left.x, left.y)
  ctx.closePath()
  ctx.fillStyle = palette.youFill
  ctx.fill()
  ctx.lineWidth = Math.max(1, u)
  ctx.strokeStyle = palette.youStroke
  ctx.stroke()
  ctx.font = forgedFont('plain', labelFontPx)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const lx = clampLabelX(ctx, 'YOU', origin.x, area, pad)
  const ly = Math.min(origin.y + 14 * arrowScale, area.y + area.h - pad - labelFontPx * 1.15)
  fillMapText(ctx, 'YOU', lx, ly, u, palette.youLabel, palette)
  const tw = ctx.measureText('YOU').width
  return { id: 'you', text: 'YOU', fontPx: labelFontPx, x: lx - tw / 2, y: ly, w: tw, h: labelFontPx * 1.15 }
}

/** Original desktop map drawing path (Forged stays byte-for-byte identical; Terminal/Parchment/Glass follow kit palette). */
function drawDesktopWorldMap(ctx: CanvasRenderingContext2D, state: WorldMapState): { hits: MapHit[]; labels: PlacedMapLabel[] } {
  const palette = getMapThemePalette(state.style)
  const width = ctx.canvas.width
  const height = ctx.canvas.height
  const u = width / 800
  const baseLs = mapLabelScale(state)
  const itemCount = state.agents.length + (state.players?.length ?? 0) + state.places.length
  const ls = baseLs > 1.2 && itemCount > 9 ? Math.max(1.5, baseLs - (itemCount - 9) * 0.09) : baseLs
  const ms = 1 + (ls - 1) * 0.45
  const densePhone = ls > 1.2 && itemCount > 8
  const placedLabels: LabelBox[] = []
  const renderedLabels: PlacedMapLabel[] = []
  const layout = mapLayout(state, width, height)
  const { frame, area, positions, closeRect } = layout
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.textBaseline = 'alphabetic'
  const box = drawMapPanel(ctx, width, height, u, palette)
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', Math.min(36, 28 * (1 + (ls - 1) * 0.25)) * u)
  fillMapText(ctx, (state.title || 'Map').toUpperCase(), width / 2, box.y + 28 * u, u, palette.titleColor, palette)
  ctx.font = forgedFont('body', Math.min(26, 16 * Math.min(ls, 1.6)) * u, 600)
  const footer = state.touch ? 'Tap a dot or a portal. You walk there.' : 'Click a dot or a place. You walk there.'
  fillMapText(ctx, footer, width / 2, box.y + box.h - 6 * u, u, palette.footerColor, palette)

  const closeVis = Math.min(closeRect.w, 34 * u * ms)
  const closeCx = closeRect.x + closeRect.w - closeVis / 2
  const closeCy = closeRect.y + closeVis / 2
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(closeCx - closeVis / 2, closeCy - closeVis / 2, closeVis, closeVis, 5 * u)
  ctx.fillStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeBgHover : palette.closeBg
  ctx.fill()
  ctx.strokeStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeBorderHover : palette.closeBorder
  ctx.lineWidth = Math.max(1.5, 1.2 * u)
  ctx.stroke()
  ctx.strokeStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeXHover : palette.closeX
  ctx.lineWidth = Math.max(2, 1.8 * u * ms)
  ctx.lineCap = 'round'
  const xr = closeVis * 0.24
  ctx.beginPath()
  ctx.moveTo(closeCx - xr, closeCy - xr)
  ctx.lineTo(closeCx + xr, closeCy + xr)
  ctx.moveTo(closeCx + xr, closeCy - xr)
  ctx.lineTo(closeCx - xr, closeCy + xr)
  ctx.stroke()
  ctx.restore()

  roundedGround(ctx, area, u, palette)
  grid(ctx, frame, area, palette)

  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()

  const posOf = (id: string, x: number, z: number) => positions.get(id) ?? { ...projectMap(frame, x, z), rawX: projectMap(frame, x, z).x, rawY: projectMap(frame, x, z).y }
  const youAt = projectMap(frame, finite(state.you.x) ? state.you.x : 0, finite(state.you.z) ? state.you.z : 0)
  placedLabels.push({
    x: youAt.x - 24 * u * ls,
    y: youAt.y - 18 * u * ms,
    w: 48 * u * ls,
    h: 34 * u * ms + 16 * u * ls,
  })
  for (const [, p] of positions) {
    placedLabels.push({ x: p.x - 13 * u * ms, y: p.y - 13 * u * ms, w: 26 * u * ms, h: 26 * u * ms })
  }
  const drawTether = (p: { x: number; y: number; rawX: number; rawY: number }) => {
    if (Math.hypot(p.x - p.rawX, p.y - p.rawY) <= 6 * u) return
    ctx.save()
    ctx.strokeStyle = palette.tetherStroke
    ctx.lineWidth = Math.max(1, 0.8 * u)
    ctx.beginPath()
    ctx.moveTo(p.rawX, p.rawY)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ctx.restore()
  }

  const portalPlaces = state.places.filter(p => p.kind === 'portal' && finite(p.x) && finite(p.z))
  const crowdedPortals = portalPlaces.length > 6
  const priorityPortals = crowdedPortals ? nearestPortalIds(state, 5) : null

  for (const place of state.places) {
    if (!finite(place.x) || !finite(place.z)) continue
    const pid = placeId(place.id)
    const at = posOf(pid, place.x, place.z)
    drawTether(at)
    if (/pool/i.test(place.name)) {
      const rx = 9 * frame.k
      const ry = 6 * frame.k
      ctx.beginPath()
      ctx.ellipse(at.rawX, at.rawY, Math.max(8 * u, rx), Math.max(6 * u, ry), 0, 0, Math.PI * 2)
      ctx.fillStyle = palette.poolFill
      ctx.fill()
      ctx.strokeStyle = palette.poolStroke
      ctx.lineWidth = Math.max(1, u)
      ctx.stroke()
    }
    if (place.kind === 'portal') {
      ctx.strokeStyle = state.hover === pid ? palette.portalStrokeHover : palette.portalStroke
      ctx.lineWidth = 3 * u * ms
      portalArch(ctx, at.x, at.y, 12 * u * ms)
    } else {
      ctx.fillStyle = palette.placeDiamond
      diamond(ctx, at.x, at.y, 5 * u * ms)
    }
  }

  const orderedPlaces = [...state.places].filter(p => finite(p.x) && finite(p.z)).sort((a, b) => {
    const rank = (p: MapPlace) => {
      const id = placeId(p.id)
      if (state.hover === id) return 0
      if (p.kind === 'portal' && (!priorityPortals || priorityPortals.has(id))) return 1
      if (p.kind !== 'portal') return 2
      return 3
    }
    return rank(a) - rank(b)
  })
  for (const place of orderedPlaces) {
    const pid = placeId(place.id)
    const at = posOf(pid, place.x, place.z)
    if (place.kind === 'portal') {
      const isPriority = !priorityPortals || priorityPortals.has(pid) || state.hover === pid
      const fontPx = 13 * u * ls
      ctx.font = forgedFont('plain', fontPx)
      const text = densePhone && state.hover !== pid ? compactMapLabel(place.name, 15) : place.name
      const spot = placeDesktopMarkerLabel(ctx, text, at, fontPx, 17 * u * ms, area, 8 * u, placedLabels, !isPriority)
      if (!spot) continue
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, text, spot.x, spot.y, u, state.hover === pid ? palette.portalLabelHover : palette.portalLabel, palette)
      renderedLabels.push({ id: pid, text, fontPx, x: spot.box.x, y: spot.box.y, w: spot.box.w, h: spot.box.h })
    } else {
      const fontPx = 15 * u * Math.min(ls, 1.85)
      ctx.font = forgedFont('body', fontPx, 600)
      const text = densePhone ? compactMapLabel(place.name, 15) : place.name
      const spot = placeDesktopMarkerLabel(ctx, text, at, fontPx, 9 * u * ms, area, 8 * u, placedLabels, crowdedPortals)
      if (!spot) continue
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, text, spot.x, spot.y, u, palette.placeLabel, palette)
      renderedLabels.push({ id: pid, text, fontPx, x: spot.box.x, y: spot.box.y, w: spot.box.w, h: spot.box.h })
    }
  }

  for (const player of state.players ?? []) {
    if (!finite(player.x) || !finite(player.z)) continue
    const pid = playerId(player.id)
    const at = posOf(pid, player.x, player.z)
    drawTether(at)
    ctx.beginPath()
    ctx.arc(at.x, at.y, 7 * u * ms, 0, Math.PI * 2)
    ctx.fillStyle = player.color || '#67e8f9'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, 1.2 * u * ms)
    ctx.strokeStyle = state.hover === pid ? palette.playerStrokeHover : palette.playerStroke
    ctx.stroke()
    const fontPx = 13 * u * ls
    ctx.font = forgedFont('plain', fontPx)
    const text = densePhone ? compactMapLabel(player.name, 14) : player.name
    const spot = placeDesktopMarkerLabel(ctx, text, at, fontPx, 11 * u * ms, area, 8 * u, placedLabels)
    if (!spot) continue
    ctx.textAlign = spot.align
    ctx.textBaseline = spot.baseline
    fillMapText(ctx, text, spot.x, spot.y, u, palette.playerLabel, palette)
    renderedLabels.push({ id: pid, text, fontPx, x: spot.box.x, y: spot.box.y, w: spot.box.w, h: spot.box.h })
  }

  const needs = state.agents.find(agent => agent.id === state.needsId && finite(agent.x) && finite(agent.z))
  if (needs) {
    const at = posOf(agentId(needs.id), needs.x, needs.z)
    ctx.save()
    ctx.setLineDash([8 * u, 6 * u])
    ctx.strokeStyle = palette.needsLine
    ctx.lineWidth = 2 * u * ms
    ctx.beginPath()
    ctx.moveTo(youAt.x, youAt.y)
    ctx.lineTo(at.x, at.y)
    ctx.stroke()
    ctx.restore()
  }

  for (const agent of state.agents) {
    if (!finite(agent.x) || !finite(agent.z)) continue
    const aid = agentId(agent.id)
    const at = posOf(aid, agent.x, agent.z)
    drawTether(at)
    const needsThis = agent.id === state.needsId
    const radius = (needsThis ? 8 : 6) * u * ms
    if (needsThis) {
      ctx.beginPath()
      ctx.arc(at.x, at.y, 16 * u * ms, 0, Math.PI * 2)
      ctx.strokeStyle = palette.needsHaloOuter
      ctx.lineWidth = 3 * u * ms
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(at.x, at.y, 11 * u * ms, 0, Math.PI * 2)
      ctx.strokeStyle = palette.needsHaloInner
      ctx.lineWidth = 2 * u * ms
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = agent.color || palette.agentDefaultFill
    ctx.fill()
    ctx.lineWidth = Math.max(1, u * ms)
    ctx.strokeStyle = state.hover === aid ? palette.agentStrokeHover : palette.agentStroke
    ctx.stroke()
    if (needsThis) {
      const label = `${agent.name} needs you`
      const chipScale = Math.min(ls, 1.65)
      const chipFontPx = 14 * u * chipScale
      ctx.font = forgedFont('plain', chipFontPx)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const labelW = ctx.measureText(label).width
      const pad = 4 * u
      const cw = Math.min(Math.max(24 * u * chipScale, labelW + 16 * u * chipScale), Math.max(24 * u, area.w - pad * 2))
      const ch = 24 * u * chipScale
      const clampX = (x: number) => Math.min(Math.max(x, area.x + pad), area.x + area.w - pad - cw)
      const clampY = (y: number) => Math.min(Math.max(y, area.y + pad), area.y + area.h - pad - ch)
      const candidates = [
        needsChipRect(at, labelW, u, area, chipScale),
        { x: clampX(at.x - 20 * u * chipScale - cw), y: clampY(at.y - (10 + 24 * chipScale) * u), w: cw, h: ch },
        { x: clampX(at.x - cw / 2), y: clampY(at.y - 22 * u * ms - ch), w: cw, h: ch },
        { x: clampX(at.x - cw / 2), y: clampY(at.y + 22 * u * ms), w: cw, h: ch },
      ]
      const others = [...positions.entries()].filter(([id]) => id !== aid).map(([, p]) => p)
      const overlapCost = (r: { x: number; y: number; w: number; h: number }) => {
        let cost = 0
        for (const p of others) {
          const lx = p.x - 60 * u * ls
          const rx = p.x + 60 * u * ls
          const ty = p.y - 32 * u * ls
          const by = p.y + 14 * u * ms
          const ox = Math.max(0, Math.min(r.x + r.w, rx) - Math.max(r.x, lx))
          const oy = Math.max(0, Math.min(r.y + r.h, by) - Math.max(r.y, ty))
          cost += ox * oy
        }
        return cost
      }
      let chip = candidates[0]
      let bestCost = overlapCost(chip)
      for (let i = 1; i < candidates.length && bestCost > 0; i++) {
        const c = overlapCost(candidates[i])
        if (c < bestCost) {
          bestCost = c
          chip = candidates[i]
        }
      }
      ctx.fillStyle = palette.needsChipBg
      ctx.beginPath()
      ctx.roundRect(chip.x, chip.y, chip.w, chip.h, 6 * u * chipScale)
      ctx.fill()
      ctx.save()
      ctx.beginPath()
      ctx.rect(chip.x, chip.y, chip.w, chip.h)
      ctx.clip()
      ctx.fillStyle = palette.needsChipText
      ctx.fillText(label, chip.x + 8 * u * chipScale, chip.y + chip.h / 2)
      ctx.restore()
      renderedLabels.push({ id: aid, text: label, fontPx: chipFontPx, x: chip.x, y: chip.y, w: chip.w, h: chip.h })
    } else if (state.agents.length <= 16) {
      const fontPx = 12 * u * ls
      ctx.font = forgedFont('plain', fontPx)
      const text = densePhone ? compactMapLabel(agent.name, 14) : agent.name
      const spot = placeDesktopMarkerLabel(ctx, text, at, fontPx, 10 * u * ms, area, 8 * u, placedLabels)
      if (!spot) continue
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, text, spot.x, spot.y, u, palette.agentLabel, palette)
      renderedLabels.push({ id: aid, text, fontPx, x: spot.box.x, y: spot.box.y, w: spot.box.w, h: spot.box.h })
    }
  }

  renderedLabels.push(youArrow(ctx, frame, state.you, u, 12 * u * ls, u * ms, area, 8 * u, palette))
  ctx.restore()

  ctx.font = forgedFont('title', 16 * u)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  fillMapText(ctx, 'N', area.x + area.w - 18 * u, area.y + 16 * u, u, palette.compassColor, palette)
  ctx.strokeStyle = palette.compassLine
  ctx.lineWidth = Math.max(1, u)
  ctx.beginPath()
  ctx.moveTo(area.x + area.w - 18 * u, area.y + 20 * u)
  ctx.lineTo(area.x + area.w - 18 * u, area.y + 34 * u)
  ctx.stroke()
  ctx.restore()
  return { hits: layout.hits, labels: renderedLabels }
}

/** Paints the map into ctx and returns the click targets and placed label boxes. His own arrow is not a click target. */
export function drawWorldMap(ctx: CanvasRenderingContext2D, state: WorldMapState): { hits: MapHit[]; labels: PlacedMapLabel[] } {
  if (!state.touch) return drawDesktopWorldMap(ctx, state)
  const palette = getMapThemePalette(state.style)
  const width = ctx.canvas.width
  const height = ctx.canvas.height
  const { cssPx, u, headerH, footerH } = phoneSizing(state, width)
  const itemCount = state.agents.length + (state.players?.length ?? 0) + state.places.length
  const densePhone = itemCount > 8
  const placedLabels: LabelBox[] = []
  const renderedLabels: PlacedMapLabel[] = []
  const iconBoxes: LabelBox[] = []
  const layout = mapLayout(state, width, height)
  const { frame, area, positions, closeRect } = layout
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.textBaseline = 'alphabetic'
  const box = drawMapPanel(ctx, width, height, u, palette)

  // Header: on phones match KitPanel (left-aligned uppercase title + top-right ✕ on the same row).
  const rawTitle = (state.title || 'Map').toUpperCase()
  const titleFontPx = 16 * cssPx
  ctx.font = forgedFont('title', titleFontPx)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const titleX = box.x + 8 * cssPx
  const maxTitleW = Math.max(40 * cssPx, closeRect.x - titleX - 10 * cssPx)
  fillMapText(ctx, fitHeaderTitle(ctx, rawTitle, maxTitleW), titleX, box.y + headerH / 2, u, palette.titleColor, palette)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = forgedFont('body', 12.2 * cssPx, 600)
  fillMapText(ctx, 'Tap a dot or a portal. You walk there.', width / 2, box.y + box.h - Math.max(4 * cssPx, footerH * 0.28), u, palette.footerColor, palette)

  // Close badge (top-right corner inside the header bar)
  const closeVis = Math.min(closeRect.w, 40 * cssPx)
  const closeCx = closeRect.x + closeRect.w - closeVis / 2
  const closeCy = closeRect.y + closeRect.h / 2
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(closeCx - closeVis / 2, closeCy - closeVis / 2, closeVis, closeVis, 5 * cssPx)
  ctx.fillStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeBgHover : palette.closeBg
  ctx.fill()
  ctx.strokeStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeBorderHover : palette.closeBorder
  ctx.lineWidth = Math.max(1.5, 1.4 * cssPx)
  ctx.stroke()
  ctx.strokeStyle = state.hover === MAP_CLOSE_HIT_ID ? palette.closeXHover : palette.closeX
  ctx.lineWidth = Math.max(2, 2.2 * cssPx)
  ctx.lineCap = 'round'
  const xr = closeVis * 0.24
  ctx.beginPath()
  ctx.moveTo(closeCx - xr, closeCy - xr)
  ctx.lineTo(closeCx + xr, closeCy + xr)
  ctx.moveTo(closeCx + xr, closeCy - xr)
  ctx.lineTo(closeCx - xr, closeCy + xr)
  ctx.stroke()
  ctx.restore()

  roundedGround(ctx, area, u, palette)
  grid(ctx, frame, area, palette)

  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()

  const posOf = (id: string, x: number, z: number) => positions.get(id) ?? { ...projectMap(frame, x, z), rawX: projectMap(frame, x, z).x, rawY: projectMap(frame, x, z).y }
  const unitMarker = 0.82 * cssPx
  const labelPad = 7 * cssPx
  const portalFontPx = 12.5 * cssPx
  const playerFontPx = 12.5 * cssPx
  const agentFontPx = 12.2 * cssPx
  const placeFontPx = 13 * cssPx
  const youFontPx = 12.2 * cssPx

  const uprightPhone = height > width
  const portalPositionIds = new Set(
    state.places.filter(p => p.kind === 'portal' && finite(p.x) && finite(p.z)).map(p => placeId(p.id)),
  )
  const portalArchBoxes: LabelBox[] = []

  // Reserve YOU's arrow and label box first so no marker label or attention badge ever lands over YOU.
  const youAt = projectMap(frame, finite(state.you.x) ? state.you.x : 0, finite(state.you.z) ? state.you.z : 0)
  ctx.font = forgedFont('plain', youFontPx)
  const youTw = ctx.measureText('YOU').width
  const youLx = clampLabelX(ctx, 'YOU', youAt.x, area, labelPad)
  const youLy = Math.min(youAt.y + 14 * unitMarker, area.y + area.h - labelPad - youFontPx * 1.15)
  const youLabelBox: LabelBox = { x: youLx - youTw / 2 - labelPad * 0.3, y: youLy, w: youTw + labelPad * 0.6, h: youFontPx * 1.18 }
  placedLabels.push(youLabelBox)
  iconBoxes.push({ x: youAt.x - 15 * unitMarker, y: youAt.y - 16 * unitMarker, w: 30 * unitMarker, h: 30 * unitMarker })
  for (const [posId, p] of positions) {
    iconBoxes.push({ x: p.x - 12 * unitMarker, y: p.y - 12 * unitMarker, w: 24 * unitMarker, h: 24 * unitMarker })
    if (uprightPhone && portalPositionIds.has(posId)) {
      // Reserve clear air (~5.5-6 CSS px) around every portal arch stroke on upright phones so neither
      // a portal's own name nor a neighboring long portal name ever touches an arch.
      portalArchBoxes.push({ x: p.x - 16.5 * cssPx, y: p.y - 16.5 * cssPx, w: 33 * cssPx, h: 30.5 * cssPx })
    }
  }
  const drawTether = (p: { x: number; y: number; rawX: number; rawY: number }) => {
    if (Math.hypot(p.x - p.rawX, p.y - p.rawY) <= 6 * u) return
    ctx.save()
    ctx.strokeStyle = palette.tetherStroke
    ctx.lineWidth = Math.max(1, 0.8 * u)
    ctx.beginPath()
    ctx.moveTo(p.rawX, p.rawY)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ctx.restore()
  }

  const placeLabelWithFallback = (
    id: string,
    rawName: string,
    at: { x: number; y: number },
    fontPx: number,
    clearance: number,
    requireClear: boolean,
    maxChars: number,
  ) => {
    const primary = densePhone && state.hover !== id ? compactMapLabel(rawName, maxChars) : rawName
    let spot = placeMarkerLabel(ctx, primary, at, fontPx, clearance, area, labelPad, placedLabels, iconBoxes, requireClear, uprightPhone)
    let chosen = primary
    if (!spot && requireClear && primary.length > 10) {
      const shorter = compactMapLabel(rawName, 10)
      spot = placeMarkerLabel(ctx, shorter, at, fontPx, clearance, area, labelPad, placedLabels, iconBoxes, true, uprightPhone)
      chosen = shorter
    }
    if (!spot) return null
    renderedLabels.push({ id, text: chosen, fontPx, x: spot.box.x, y: spot.box.y, w: spot.box.w, h: spot.box.h })
    return { ...spot, text: chosen }
  }

  const portalPlaces = state.places.filter(p => p.kind === 'portal' && finite(p.x) && finite(p.z))
  const crowdedPortals = portalPlaces.length > 6
  const priorityPortals = crowdedPortals ? nearestPortalIds(state, 5) : null

  // Pass 1: draw all icons (places, visitors, agents + attention line/halo) first so labels never hide under later shapes.
  for (const place of state.places) {
    if (!finite(place.x) || !finite(place.z)) continue
    const pid = placeId(place.id)
    const at = posOf(pid, place.x, place.z)
    drawTether(at)
    if (/pool/i.test(place.name)) {
      const rx = 9 * frame.k
      const ry = 6 * frame.k
      ctx.beginPath()
      ctx.ellipse(at.rawX, at.rawY, Math.max(8 * u, rx), Math.max(6 * u, ry), 0, 0, Math.PI * 2)
      ctx.fillStyle = palette.poolFill
      ctx.fill()
      ctx.strokeStyle = palette.poolStroke
      ctx.lineWidth = Math.max(1, u)
      ctx.stroke()
    }
    if (place.kind === 'portal') {
      ctx.strokeStyle = state.hover === pid ? palette.portalStrokeHover : palette.portalStroke
      ctx.lineWidth = 2.4 * cssPx
      portalArch(ctx, at.x, at.y, 12 * unitMarker)
    } else {
      ctx.fillStyle = palette.placeDiamond
      diamond(ctx, at.x, at.y, 5.5 * unitMarker)
    }
  }

  const youX = finite(state.you.x) ? state.you.x : 0
  const youZ = finite(state.you.z) ? state.you.z : 0
  const orderedPlayers = [...(state.players ?? [])]
    .filter(p => finite(p.x) && finite(p.z))
    .sort((a, b) => {
      if (state.hover === playerId(a.id)) return -1
      if (state.hover === playerId(b.id)) return 1
      return Math.hypot(a.x - youX, a.z - youZ) - Math.hypot(b.x - youX, b.z - youZ)
    })
  for (const player of orderedPlayers) {
    const pid = playerId(player.id)
    const at = posOf(pid, player.x, player.z)
    drawTether(at)
    ctx.beginPath()
    ctx.arc(at.x, at.y, 7 * unitMarker, 0, Math.PI * 2)
    ctx.fillStyle = player.color || '#67e8f9'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, 1.2 * unitMarker)
    ctx.strokeStyle = state.hover === pid ? palette.playerStrokeHover : palette.playerStroke
    ctx.stroke()
  }

  const needs = state.agents.find(agent => agent.id === state.needsId && finite(agent.x) && finite(agent.z))
  if (needs) {
    const at = posOf(agentId(needs.id), needs.x, needs.z)
    ctx.save()
    ctx.setLineDash([8 * u, 6 * u])
    ctx.strokeStyle = palette.needsLine
    ctx.lineWidth = 2 * unitMarker
    ctx.beginPath()
    ctx.moveTo(youAt.x, youAt.y)
    ctx.lineTo(at.x, at.y)
    ctx.stroke()
    ctx.restore()
  }

  for (const agent of state.agents) {
    if (!finite(agent.x) || !finite(agent.z)) continue
    const aid = agentId(agent.id)
    const at = posOf(aid, agent.x, agent.z)
    drawTether(at)
    const needsThis = agent.id === state.needsId
    const radius = (needsThis ? 8 : 6) * unitMarker
    if (needsThis) {
      ctx.beginPath()
      ctx.arc(at.x, at.y, 16 * unitMarker, 0, Math.PI * 2)
      ctx.strokeStyle = palette.needsHaloOuter
      ctx.lineWidth = 3 * unitMarker
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(at.x, at.y, 11 * unitMarker, 0, Math.PI * 2)
      ctx.strokeStyle = palette.needsHaloInner
      ctx.lineWidth = 2 * unitMarker
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = agent.color || palette.agentDefaultFill
    ctx.fill()
    ctx.lineWidth = Math.max(1, unitMarker)
    ctx.strokeStyle = state.hover === aid ? palette.agentStrokeHover : palette.agentStroke
    ctx.stroke()
  }

  // Pass 2: place and reserve the attention badge FIRST (after YOU) so every other phone label routes cleanly around it.
  if (needs) {
    const aid = agentId(needs.id)
    const at = posOf(aid, needs.x, needs.z)
    const label = `${needs.name} needs you`
    const chipScale = Math.max(1, (13 * cssPx) / (14 * u))
    const chipFontPx = 13 * cssPx
    ctx.font = forgedFont('plain', chipFontPx)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const labelW = ctx.measureText(label).width
    const pad = 4 * u
    const cw = Math.min(Math.max(24 * u * chipScale, labelW + 16 * u * chipScale), Math.max(24 * u, area.w - pad * 2))
    const ch = 24 * u * chipScale
    const clampX = (x: number) => Math.min(Math.max(x, area.x + pad), area.x + area.w - pad - cw)
    const clampY = (y: number) => Math.min(Math.max(y, area.y + pad), area.y + area.h - pad - ch)
    const candidates: LabelBox[] = [
      needsChipRect(at, labelW, u, area, chipScale),
      { x: clampX(at.x - 20 * u * chipScale - cw), y: clampY(at.y - (10 + 24 * chipScale) * u), w: cw, h: ch },
      { x: clampX(at.x - cw / 2), y: clampY(at.y - 22 * unitMarker - ch), w: cw, h: ch },
      { x: clampX(at.x - cw / 2), y: clampY(at.y + 22 * unitMarker), w: cw, h: ch },
      { x: clampX(at.x - cw / 2), y: clampY(youLabelBox.y - ch - labelPad), w: cw, h: ch },
      { x: clampX(at.x - cw / 2), y: clampY(youLabelBox.y + youLabelBox.h + labelPad), w: cw, h: ch },
      { x: clampX(area.x + pad), y: clampY(area.y + pad), w: cw, h: ch },
      { x: clampX(area.x + area.w - pad - cw), y: clampY(area.y + area.h - pad - ch), w: cw, h: ch },
    ]
    let chip = candidates[0]
    let bestScore = Infinity
    for (let i = 0; i < candidates.length; i++) {
      const r = candidates[i]
      let labelOverlap = 0
      for (const prev of placedLabels) labelOverlap += boxOverlapArea(r, prev)
      let iconOverlap = 0
      for (const icon of iconBoxes) iconOverlap += boxOverlapArea(r, icon)
      const score = labelOverlap * 100 + iconOverlap + i * 0.01
      if (score < bestScore) {
        bestScore = score
        chip = r
      }
    }
    ctx.fillStyle = palette.needsChipBg
    ctx.beginPath()
    ctx.roundRect(chip.x, chip.y, chip.w, chip.h, 6 * u * chipScale)
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.rect(chip.x, chip.y, chip.w, chip.h)
    ctx.clip()
    ctx.fillStyle = palette.needsChipText
    ctx.fillText(label, chip.x + 8 * u * chipScale, chip.y + chip.h / 2)
    ctx.restore()
    placedLabels.push({ x: chip.x - labelPad * 0.25, y: chip.y - labelPad * 0.25, w: chip.w + labelPad * 0.5, h: chip.h + labelPad * 0.5 })
    renderedLabels.push({ id: aid, text: label, fontPx: chipFontPx, x: chip.x, y: chip.y, w: chip.w, h: chip.h })
  }

  // Pass 3: label priority portals, visitors, remaining places/portals, and other agents — all strictly clear of YOU and the attention badge.
  const orderedPlaces = [...state.places].filter(p => finite(p.x) && finite(p.z)).sort((a, b) => {
    const rank = (p: MapPlace) => {
      const id = placeId(p.id)
      if (state.hover === id) return 0
      if (p.kind === 'portal' && (!priorityPortals || priorityPortals.has(id))) return 1
      if (p.kind !== 'portal') return 2
      return 3
    }
    const rDiff = rank(a) - rank(b)
    if (rDiff !== 0) return rDiff
    return Math.hypot(a.x - youX, a.z - youZ) - Math.hypot(b.x - youX, b.z - youZ)
  })
  const placeUprightPortalLabel = (
    id: string,
    rawName: string,
    at: { x: number; y: number },
    requireClear: boolean,
  ): { x: number; align: 'center' | 'left' | 'right'; box: LabelBox; lines: string[]; fontPx: number; lineH: number } | null => {
    const cleanName = rawName.trim().replace(/\s+/g, ' ')
    // Let long multi-word portal names breathe onto 2 full untruncated lines (>= 12 CSS px) when clear air
    // allows, while keeping tighter wrapped and compact variants for crowded 14-portal / 360px hubs.
    const maxLineW = Math.min(132 * cssPx, area.w * 0.42)
    const tightLineW = Math.min(116 * cssPx, area.w * 0.37)
    const aboveClearance = 17.5 * cssPx
    const belowClearance = 15 * cssPx
    const sideClearance = 17.5 * cssPx
    const minLeft = area.x + labelPad * 0.5
    const maxRight = area.x + area.w - labelPad * 0.5
    const minTop = area.y + labelPad * 0.5
    const maxBottom = area.y + area.h - labelPad * 0.5

    type Variant = { fontPx: number; lines: string[]; textW: number; penalty: number }
    const variants: Variant[] = []
    const seen = new Set<string>()
    const pushVariant = (fontPx: number, lines: string[], textW: number, penalty: number) => {
      const key = `${Math.round(fontPx * 10)}:${lines.join('|')}`
      if (seen.has(key)) return
      seen.add(key)
      variants.push({ fontPx, lines, textW, penalty })
    }

    const fontSteps: Array<[number, number]> = [
      [portalFontPx, 0],
      [12 * cssPx, 0.25],
    ]
    for (let s = 0; s < fontSteps.length; s++) {
      const [fp, penalty] = fontSteps[s]
      ctx.font = forgedFont('plain', fp)
      const measure = (t: string) => ctx.measureText(t).width
      const wrapped = wrapUprightPortalLabel(measure, cleanName, maxLineW)
      if (!wrapped.overflow) {
        pushVariant(fp, wrapped.lines, wrapped.width, penalty)
        // If a multi-word name stayed on one line near the width cap, also offer a narrower 2-line wrap
        // so it can dodge a neighboring arch without shrinking or truncating.
        if (wrapped.lines.length === 1 && cleanName.includes(' ') && wrapped.width > maxLineW * 0.62) {
          const tighter = wrapUprightPortalLabel(measure, cleanName, wrapped.width * 0.72)
          if (tighter.lines.length === 2 && !tighter.overflow) {
            pushVariant(fp, tighter.lines, tighter.width, penalty + 0.12)
          }
        }
      } else if (s === fontSteps.length - 1) {
        const fitted = wrapped.lines.map(line => fitLineWithEllipsis(measure, line, maxLineW))
        const textW = Math.max(...fitted.map(measure))
        pushVariant(fp, fitted, textW, penalty + 0.35)
      }
      // Also offer the tighter 116-px-capped variant so ultra-crowded 360px hubs retain full 4.5 CSS px arch air.
      const tightWrapped = wrapUprightPortalLabel(measure, cleanName, tightLineW)
      if (!tightWrapped.overflow) {
        pushVariant(fp, tightWrapped.lines, tightWrapped.width, penalty + 0.16)
      } else if (s === fontSteps.length - 1) {
        const fittedTight = tightWrapped.lines.map(line => fitLineWithEllipsis(measure, line, tightLineW))
        pushVariant(fp, fittedTight, Math.max(...fittedTight.map(measure)), penalty + 0.45)
      }
    }
    // Compact single-line fallback at 12 CSS px helps tight hubs / hovered portals slip clear of adjacent arches.
    {
      const fp = 12 * cssPx
      ctx.font = forgedFont('plain', fp)
      const measure = (t: string) => ctx.measureText(t).width
      const compact = fitLineWithEllipsis(measure, cleanName, Math.min(82 * cssPx, tightLineW * 0.72))
      pushVariant(fp, [compact], measure(compact), 0.85)
    }

    let best: {
      x: number
      align: 'center' | 'left' | 'right'
      box: LabelBox
      lines: string[]
      fontPx: number
      lineH: number
      archOverlap: number
      labelOverlap: number
      score: number
    } | null = null

    for (const variant of variants) {
      const lineH = variant.fontPx * 1.16
      const w = variant.textW + labelPad * 0.6
      const h = variant.lines.length * lineH
      const clampCenterX = (x: number) => {
        const lo = minLeft + w / 2
        const hi = maxRight - w / 2
        return lo >= hi ? area.x + area.w / 2 : Math.min(Math.max(x, lo), hi)
      }
      const aboveTop = at.y - aboveClearance - h
      const belowTop = at.y + belowClearance
      const canAbove = aboveTop >= minTop
      const canBelow = belowTop + h <= maxBottom
      const cx = clampCenterX(at.x)
      const midTop = Math.min(Math.max(at.y - h / 2, minTop), maxBottom - h)
      const shiftX = Math.max(sideClearance * 1.05, w * 0.36)

      const candidates: Array<{ x: number; align: 'center' | 'left' | 'right'; box: LabelBox }> = []
      if (canAbove) {
        candidates.push({ x: cx, align: 'center', box: { x: cx - w / 2, y: aboveTop, w, h } })
      }
      if (canBelow) {
        candidates.push({ x: cx, align: 'center', box: { x: cx - w / 2, y: belowTop, w, h } })
      }
      const rightX = at.x + sideClearance
      if (rightX + w <= maxRight) {
        candidates.push({ x: rightX + labelPad * 0.3, align: 'left', box: { x: rightX, y: midTop, w, h } })
      }
      const leftX = at.x - sideClearance
      if (leftX - w >= minLeft) {
        candidates.push({ x: leftX - labelPad * 0.3, align: 'right', box: { x: leftX - w, y: midTop, w, h } })
      }
      for (const sx of [shiftX, -shiftX]) {
        const dx = clampCenterX(at.x + sx)
        if (canAbove) {
          candidates.push({ x: dx, align: 'center', box: { x: dx - w / 2, y: aboveTop, w, h } })
        }
        if (canBelow) {
          candidates.push({ x: dx, align: 'center', box: { x: dx - w / 2, y: belowTop, w, h } })
        }
      }
      // Slightly wider stepped nudges help crowded rings & hovered portals keep full arch air without colliding.
      for (const stepY of [10 * cssPx, 20 * cssPx, 30 * cssPx]) {
        if (aboveTop - stepY >= minTop) {
          candidates.push({ x: cx, align: 'center', box: { x: cx - w / 2, y: aboveTop - stepY, w, h } })
        }
        if (belowTop + stepY + h <= maxBottom) {
          candidates.push({ x: cx, align: 'center', box: { x: cx - w / 2, y: belowTop + stepY, w, h } })
        }
        for (const sx of [shiftX, -shiftX, shiftX * 1.5, -shiftX * 1.5]) {
          const dx = clampCenterX(at.x + sx)
          if (aboveTop - stepY >= minTop) {
            candidates.push({ x: dx, align: 'center', box: { x: dx - w / 2, y: aboveTop - stepY, w, h } })
          }
          if (belowTop + stepY + h <= maxBottom) {
            candidates.push({ x: dx, align: 'center', box: { x: dx - w / 2, y: belowTop + stepY, w, h } })
          }
        }
        for (const sy of [-stepY, stepY]) {
          const ny = midTop + sy
          if (ny >= minTop && ny + h <= maxBottom) {
            if (rightX + w <= maxRight) {
              candidates.push({ x: rightX + labelPad * 0.3, align: 'left', box: { x: rightX, y: ny, w, h } })
            }
            if (leftX - w >= minLeft) {
              candidates.push({ x: leftX - labelPad * 0.3, align: 'right', box: { x: leftX - w, y: ny, w, h } })
            }
          }
        }
      }
      if (!candidates.length) {
        const y = Math.min(Math.max(aboveTop, minTop), maxBottom - h)
        candidates.push({ x: cx, align: 'center', box: { x: cx - w / 2, y, w, h } })
      }

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i]
        let archOverlap = 0
        for (const arch of portalArchBoxes) archOverlap += boxOverlapArea(cand.box, arch)
        let labelOverlap = 0
        for (const prev of placedLabels) labelOverlap += boxOverlapArea(cand.box, prev)
        let iconOverlap = 0
        for (const icon of iconBoxes) iconOverlap += boxOverlapArea(cand.box, icon)
        const tieScore = iconOverlap * 50 + variant.penalty + i * 0.01
        let better = false
        if (!best) {
          better = true
        } else if (requireClear) {
          // Resting map: never lie on another name; among label-clear spots, prefer 0 (or least) arch overlap.
          if ((labelOverlap === 0) !== (best.labelOverlap === 0)) {
            better = labelOverlap === 0
          } else if (labelOverlap !== best.labelOverlap) {
            better = labelOverlap < best.labelOverlap
          } else if ((archOverlap === 0) !== (best.archOverlap === 0)) {
            better = archOverlap === 0
          } else if (archOverlap !== best.archOverlap) {
            better = archOverlap < best.archOverlap
          } else {
            better = tieScore < best.score
          }
        } else {
          // Pointed/hovered portal: arch clearance first, then label overlap, never dropped.
          if ((archOverlap === 0) !== (best.archOverlap === 0)) {
            better = archOverlap === 0
          } else if (archOverlap !== best.archOverlap) {
            better = archOverlap < best.archOverlap
          } else if ((labelOverlap === 0) !== (best.labelOverlap === 0)) {
            better = labelOverlap === 0
          } else if (labelOverlap !== best.labelOverlap) {
            better = labelOverlap < best.labelOverlap
          } else {
            better = tieScore < best.score
          }
        }
        if (better) {
          best = {
            x: cand.x,
            align: cand.align,
            box: cand.box,
            lines: variant.lines,
            fontPx: variant.fontPx,
            lineH,
            archOverlap,
            labelOverlap,
            score: tieScore,
          }
        }
      }
    }

    // Resting map rejects only for label overlap (least arch overlap wins among clear spots);
    // pointed/hovered portal keeps its best-clearance spot and is never dropped.
    if (!best || (requireClear && best.labelOverlap > 0)) return null
    placedLabels.push(best.box)
    renderedLabels.push({
      id,
      text: best.lines.join('\n'),
      fontPx: best.fontPx,
      x: best.box.x,
      y: best.box.y,
      w: best.box.w,
      h: best.box.h,
    })
    return best
  }

  const labelPlace = (place: MapPlace, requireClear: boolean) => {
    const pid = placeId(place.id)
    const at = posOf(pid, place.x, place.z)
    if (place.kind === 'portal') {
      if (uprightPhone) {
        const spot = placeUprightPortalLabel(pid, place.name, at, requireClear)
        if (!spot) return
        ctx.font = forgedFont('plain', spot.fontPx)
        ctx.textAlign = spot.align
        ctx.textBaseline = 'top'
        const color = state.hover === pid ? palette.portalLabelHover : palette.portalLabel
        for (let i = 0; i < spot.lines.length; i++) {
          fillMapText(ctx, spot.lines[i], spot.x, spot.box.y + i * spot.lineH, u, color, palette)
        }
        return
      }
      ctx.font = forgedFont('plain', portalFontPx)
      const spot = placeLabelWithFallback(pid, place.name, at, portalFontPx, 17 * unitMarker, requireClear, 15)
      if (!spot) return
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, spot.text, spot.x, spot.y, u, state.hover === pid ? palette.portalLabelHover : palette.portalLabel, palette)
    } else {
      ctx.font = forgedFont('body', placeFontPx, 600)
      const spot = placeLabelWithFallback(pid, place.name, at, placeFontPx, 9 * unitMarker, requireClear, 15)
      if (!spot) return
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, spot.text, spot.x, spot.y, u, palette.placeLabel, palette)
    }
  }
  const priorityPlaces = orderedPlaces.filter(p => {
    const id = placeId(p.id)
    return state.hover === id || (p.kind === 'portal' && (!priorityPortals || priorityPortals.has(id)))
  })
  const otherPlaces = orderedPlaces.filter(p => !priorityPlaces.includes(p))

  for (const place of priorityPlaces) {
    const pid = placeId(place.id)
    labelPlace(place, state.hover !== pid)
  }
  for (const player of orderedPlayers) {
    const pid = playerId(player.id)
    const at = posOf(pid, player.x, player.z)
    ctx.font = forgedFont('plain', playerFontPx)
    const spot = placeLabelWithFallback(pid, player.name, at, playerFontPx, 11 * unitMarker, state.hover !== pid, 14)
    if (!spot) continue
    ctx.textAlign = spot.align
    ctx.textBaseline = spot.baseline
    fillMapText(ctx, spot.text, spot.x, spot.y, u, palette.playerLabel, palette)
  }
  for (const place of otherPlaces) {
    const pid = placeId(place.id)
    labelPlace(place, state.hover !== pid)
  }
  if (state.agents.length <= 16) {
    for (const agent of state.agents) {
      if (!finite(agent.x) || !finite(agent.z) || agent.id === state.needsId) continue
      const aid = agentId(agent.id)
      const at = posOf(aid, agent.x, agent.z)
      ctx.font = forgedFont('plain', agentFontPx)
      const spot = placeLabelWithFallback(aid, agent.name, at, agentFontPx, 10 * unitMarker, state.hover !== aid, 14)
      if (!spot) continue
      ctx.textAlign = spot.align
      ctx.textBaseline = spot.baseline
      fillMapText(ctx, spot.text, spot.x, spot.y, u, palette.agentLabel, palette)
    }
  }

  renderedLabels.push(youArrow(ctx, frame, state.you, u, youFontPx, unitMarker, area, labelPad, palette))
  ctx.restore()

  const compassFontPx = 13 * cssPx
  const compassX = area.x + area.w - 14 * cssPx
  const compassY = area.y + 15 * cssPx
  ctx.font = forgedFont('title', compassFontPx)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  fillMapText(ctx, 'N', compassX, compassY, u, palette.compassColor, palette)
  ctx.strokeStyle = palette.compassLine
  ctx.lineWidth = Math.max(1, u)
  ctx.beginPath()
  ctx.moveTo(compassX, compassY + 4 * cssPx)
  ctx.lineTo(compassX, compassY + 16 * cssPx)
  ctx.stroke()
  ctx.restore()
  return { hits: layout.hits, labels: renderedLabels }
}
