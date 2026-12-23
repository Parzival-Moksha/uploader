'use client'
// ░▒▓ A Studio station seen from afar: a picture of its own panel ▓▒░
// The owner, 4 Dec (via Anorak 10:13): at Sound effects he saw two formats depending on the angle and distance, "is
// this the new format or the old format? I'm confused". The page panel (StationPanel3D) draws over everything, walls
// included, so from afar a station must be a mesh (walls hide it); that mesh used to be the old drum board. Now it is
// the same panel, painted on a canvas in the panel's own colours, frame and rows (title, mode row, chips, bars, line):
// near, in front and facing, the live panel fades in over it at the same place and size, and it reads as one object.
// Its size follows the live panel's measured height. A click on it is the quick change (F), as the drum's was.
// `lit`: E and F would act on this station right now (station-focus.ts): an edge in its colour around the plate, so
// nobody presses into nothing (Anorak, 4 Dec; the live panel near shows the same with its .near glow).

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import {
  PANEL_PX_PER_M, PANEL_WIDTH_PX, chipWord, chipsWord, levelSteps, modesFor, panelLine, soonWord, type PanelKind, type PanelMode, type PanelState,
} from '@/lib/studio/station-panel'
import { hasPreview, previewPlan } from '@/lib/studio/station-preview'

export interface FarPlateModel {
  stationKey: string
  title: string
  accent: string
  kind: PanelKind
  state: PanelState
  details: readonly string[]
  noAuto: boolean
  status: 'works' | 'soon' | 'always'
  statusLine: string
  locked: boolean
  why: string
  /** The key this person lacks, by name ('ElevenLabs key'): the plate says NEEDS A KEY instead of its controls. */
  needsKey?: string
  /** The plaque's words (hidden from afar, as the live panel's is: only its room is kept). */
  explain: string
  tag: { label: string; color: string } | null
  /** A level in milliseconds (Pacing): the pause length and its line. */
  ms?: { value: string; line: string } | null
  /** Its preview plays now (Music, Sound effects): the HEAR row reads STOP. */
  playing?: boolean
  conversation?: boolean
}

const PX = 2 // canvas pixels per panel pixel (from afar)
/** Canvas pixels per panel pixel when the plate IS the live panel (StationScenePanel3D): read up close, so sharper. */
export const PX_LIVE = 3

/** A place on the plate a click or a tap acts on, in panel pixels (x, y from the top left), with what it does. */
export interface PlateHit { id: string; x: number; y: number; w: number; h: number }

/** How the plate is painted: `near` drops the far muting and shows the plaque's words (the live panel's .near);
 *  `hover` outlines that hit; `hits` collects every place a click acts on; `open` says the mouse is the panel's;
 *  `px` canvas pixels per panel pixel; `keys` the use and focus keys' names for the foot. */
export interface PaintOptions { near?: boolean; hover?: string | null; hits?: PlateHit[]; open?: boolean; px?: number; keys?: { use: string; focus: string } }
export const C = { walnut: '#6b3f22', walnutDark: '#4a2a18', face: '#10262a', brass: '#c9a463', brassHi: '#e8c88a', cream: '#ffe8c2', muted: '#d9c7a6', well: '#0b1a1d', edge: '#2b4a4f', dark: '#1b1410' }
const MODE_WORD: Record<PanelMode, string> = { off: 'OFF', auto: 'AUTO', on: 'ON', count: 'COUNT', range: 'RANGE' }
const FONT = 'Inter, system-ui, sans-serif'

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, spacing = 0, align: CanvasTextAlign = 'center'): void {
  ctx.font = `700 ${size}px ${FONT}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ;(ctx as unknown as { letterSpacing?: string }).letterSpacing = `${spacing * size}px`
  ctx.fillText(s, x, y)
  ;(ctx as unknown as { letterSpacing?: string }).letterSpacing = '0px'
}

/** Words wrapped to a width: the lines. */
function wrap(ctx: CanvasRenderingContext2D, s: string, size: number, width: number): string[] {
  ctx.font = `700 ${size}px ${FONT}`
  const out: string[] = []
  let line = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word } else line = next
  }
  if (line) out.push(line)
  return out
}

function button(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string, on: boolean, accent: string, size = 22, dashed = false, hit?: { id: string; o?: PaintOptions }): void {
  if (hit?.o?.hits) hit.o.hits.push({ id: hit.id, x, y, w, h })
  roundRect(ctx, x, y, w, h, 12)
  ctx.fillStyle = on ? accent : C.well
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = on ? C.cream : C.edge
  ctx.setLineDash(dashed ? [8, 6] : [])
  ctx.stroke()
  ctx.setLineDash([])
  text(ctx, label, x + w / 2, y + h / 2, size, on ? C.dark : C.muted, 0.05)
}

/** Paints the panel as the live one lays it out (panel pixels; the canvas is `px` times larger). Returns where its
 *  content ends (panel pixels): the panel's height is that plus the foot's room (plateHeight). */
export function paintFarPlate(ctx: CanvasRenderingContext2D, m: FarPlateModel, heightPx: number, o: PaintOptions = {}): number {
  const W = PANEL_WIDTH_PX, H = heightPx
  const px = o.px ?? PX
  ctx.setTransform(px, 0, 0, px, 0, 0)
  ctx.clearRect(0, 0, W, H)
  const at = (id: string) => ({ id, o })
  // The live panel from afar is a little muted (its .far class); near, it is not.
  ctx.filter = o.near ? 'none' : 'saturate(0.85) brightness(0.92)'
  // Walnut body with its brass edge.
  roundRect(ctx, 0, 0, W, H, 22)
  const wood = ctx.createLinearGradient(0, 0, W * 0.6, H)
  wood.addColorStop(0, C.walnut); wood.addColorStop(1, C.walnutDark)
  ctx.fillStyle = wood
  ctx.fill()
  ctx.lineWidth = 3; ctx.strokeStyle = C.brass
  roundRect(ctx, 1.5, 1.5, W - 3, H - 3, 21); ctx.stroke()
  // The face, with the station's colour along its top and bottom.
  const fx = 14, fy = 14, fw = W - 28, fh = H - 28
  roundRect(ctx, fx, fy, fw, fh, 12); ctx.fillStyle = C.face; ctx.fill()
  ctx.fillStyle = m.accent
  ctx.fillRect(fx + 10, fy, fw - 20, 3); ctx.fillRect(fx + 10, fy + fh - 3, fw - 20, 3)
  // Rivets.
  for (const [rx, ry] of [[13, 13], [W - 13, 13], [13, H - 13], [W - 13, H - 13]]) {
    const g = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 6)
    g.addColorStop(0, '#fff2cc'); g.addColorStop(0.55, C.brass); g.addColorStop(1, '#7a5b2e')
    ctx.beginPath(); ctx.arc(rx, ry, 6, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill()
  }
  const inner = fw - 44
  const left = fx + 22
  let y = fy + 18
  text(ctx, m.title.toUpperCase(), W / 2, y + 20, 36, C.brassHi, 0.12)
  y += 40
  if (m.tag) {
    ctx.font = `700 15px ${FONT}`
    const tw = ctx.measureText(m.tag.label).width + 24 + m.tag.label.length * 2
    roundRect(ctx, W / 2 - tw / 2, y + 6, tw, 22, 11); ctx.fillStyle = m.tag.color; ctx.fill()
    text(ctx, m.tag.label, W / 2, y + 17, 15, C.dark, 0.14)
    y += 28
  }
  // The plaque's room (its words show only near, as on the live panel).
  if (m.explain) {
    const lines = wrap(ctx, m.explain, 19, inner - 24)
    const ph = 16 + lines.length * 24
    if (o.near) {
      const g = ctx.createLinearGradient(0, y + 10, 0, y + 10 + ph)
      g.addColorStop(0, '#d8b878'); g.addColorStop(1, C.brass)
      roundRect(ctx, left, y + 10, inner, ph, 6); ctx.fillStyle = g; ctx.fill()
      lines.forEach((l, i) => text(ctx, l, W / 2, y + 10 + 8 + 12 + i * 24, 19, '#2a1a0e'))
    }
    y += 10 + 16 + 16 + lines.length * 24
  }
  // A skill lock, wrapped inside the face (Architect, 9 Dec: it ran over the frame), never on a station that is ALWAYS on.
  if (m.locked && !m.needsKey && m.status !== 'always') {
    for (const l of wrap(ctx, `${m.why || 'Needs setup'} · click to learn`, 21, inner)) { text(ctx, l, W / 2, y + 4, 21, '#fca5a5'); y += 27 }
    y += 3
  }
  const line = (s: string) => { for (const l of wrap(ctx, s, 26, inner)) { text(ctx, l, W / 2, y + 17, 26, C.muted, 0.04); y += 34 } }
  if (m.needsKey && m.status === 'works') {
    // A key this person lacks (Architect, 6 Dec; Hipster's rule): NEEDS / A KEY large, the key's name, F opens the keychain.
    text(ctx, 'NEEDS', W / 2, y + 40, 72, C.cream, 0.04); y += 76
    text(ctx, 'A KEY', W / 2, y + 40, 72, C.cream, 0.04); y += 86
    text(ctx, m.needsKey, W / 2, y + 14, 26, C.brassHi, 0.04); y += 36
    text(ctx, 'press F', W / 2, y + 10, 18, C.muted, 0.06); y += 28
  } else if (m.status === 'soon' && !soonWord(m.statusLine)) {
    // Its own line big, as the live panel shows it (not the word SOON).
    for (const l of wrap(ctx, m.statusLine, 40, inner)) { text(ctx, l, W / 2, y + 30, 40, C.cream); y += 46 }
    y += 14
  } else if (m.status === 'soon') {
    text(ctx, 'SOON', W / 2, y + 44, 72, m.accent, 0.1); y += 96
    line(m.statusLine)
  } else if (m.status === 'always') {
    text(ctx, 'ALWAYS', W / 2, y + 18, 30, C.brassHi, 0.12); y += 36
    text(ctx, 'ON', W / 2, y + 44, 84, C.cream, 0.04); y += 92
    line(m.statusLine)
  } else {
    const s = m.state
    if (m.kind !== 'level') {
      const modes = modesFor(m.kind, m.noAuto)
      const bw = (inner - 8 * (modes.length - 1)) / modes.length
      modes.forEach((mode, i) => button(ctx, left + i * (bw + 8), y, bw, 60, MODE_WORD[mode], s.mode === mode, m.accent, 22, false, at(`mode:${mode}`)))
      y += 76
    }
    if (m.kind === 'count' && s.mode === 'count') {
      button(ctx, left, y, 96, 96, '▼', false, m.accent, 54, false, at('count:-1')); button(ctx, left + inner - 96, y, 96, 96, '▲', false, m.accent, 54, false, at('count:1'))
      text(ctx, String(s.count), W / 2, y + 44, 112, C.cream)
      text(ctx, s.count === 1 ? 'short per video' : 'shorts per video', W / 2, y + 104, 20, C.muted)
      y += 124
    } else if (m.kind === 'count' && s.mode === 'range') {
      const mw = (inner - 60) / 2
      // Each end as the live panel's mini row: down, its number, up.
      for (const [end, x0] of [['from', left], ['to', left + inner - mw]] as const) {
        roundRect(ctx, x0, y + 14, mw, 68, 14); ctx.fillStyle = C.well; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.edge; ctx.stroke()
        button(ctx, x0 + 6, y + 20, 56, 56, '▼', false, m.accent, 30, false, at(`${end}:-1`))
        button(ctx, x0 + mw - 62, y + 20, 56, 56, '▲', false, m.accent, 30, false, at(`${end}:1`))
        text(ctx, String(end === 'from' ? s.from : s.to), x0 + mw / 2, y + 48, 46, C.cream)
      }
      text(ctx, 'to', W / 2, y + 48, 22, C.muted)
      y += 92
      text(ctx, 'shorts per video, Tyler picks within', W / 2, y + 10, 20, C.muted); y += 30
    } else if (m.kind === 'choice' && s.mode === 'on' && m.details.length) {
      text(ctx, chipsWord(m.stationKey), W / 2, y - 2, 15, C.brassHi, 0.08); y += 16
      const per = 3, cw = (inner - 8 * (per - 1)) / per
      m.details.forEach((d, i) => button(ctx, left + (i % per) * (cw + 8), y + Math.floor(i / per) * 68, cw, 60, chipWord(d), s.choice === d, m.accent, 21, false, at(`chip:${d}`)))
      y += Math.ceil(m.details.length / per) * 68
    } else if (m.kind === 'level') {
      text(ctx, 'LEVEL', W / 2, y - 2, 15, C.brassHi, 0.08); y += 14
      const steps = ['off', ...levelSteps(m.details)]
      const bw = (inner - 6 * (steps.length - 1)) / steps.length
      steps.forEach((step, i) => {
        const on = step === 'off' ? s.mode === 'off' : s.mode === 'on' && s.choice === step
        const h = 120 * (0.34 + (0.66 * i) / Math.max(1, steps.length - 1))
        o.hits?.push({ id: `level:${step}`, x: left + i * (bw + 6), y, w: bw, h: 120 })   // the whole column takes the click, not only the bar
        roundRect(ctx, left + i * (bw + 6), y + 120 - h, bw, h, 12)
        ctx.fillStyle = on ? m.accent : C.well; ctx.fill()
        ctx.lineWidth = 2; ctx.strokeStyle = on ? C.cream : C.edge; ctx.stroke()
        text(ctx, step.toUpperCase(), left + i * (bw + 6) + bw / 2, y + 120 - 18, 19, on ? C.dark : C.muted)
      })
      y += 130
      if (m.ms) {
        button(ctx, left, y + 10, 64, 60, '▼', false, m.accent, 32, false, at('ms:-1')); button(ctx, left + inner - 64, y + 10, 64, 60, '▲', false, m.accent, 32, false, at('ms:1'))
        text(ctx, m.ms.value, W / 2, y + 40, 46, C.cream)
        y += 76
        line(m.ms.line)
      }
      button(ctx, left, y + 8, inner, 60, 'AUTO · Tyler decides', s.mode === 'auto', m.accent, 22, true, at('mode:auto'))
      y += 76
    }
    if (m.stationKey === 'diarization' && m.conversation) {
      button(ctx, left, y + 12, inner, 58, 'CONVERSATION', false, m.accent, 24, false, at('conversation'))
      y += 72
    }
    // Music and Sound effects: the HEAR button, as the live panel has it (station-preview.ts).
    if (hasPreview(m.stationKey)) {
      const plan = previewPlan(m.stationKey, s)
      button(ctx, left, y + 12, inner, 58, m.playing ? `■ STOP ${(plan?.label ?? '').toUpperCase()}` : plan ? `▶ HEAR ${plan.label.toUpperCase()}` : 'OFF · NOTHING TO HEAR', Boolean(m.playing), m.accent, 24, false, at('hear'))
      y += 72
    }
    const said = panelLine(m.stationKey, s) || (m.kind === 'choice' && s.mode === 'on' && !m.details.length ? 'on' : '')
    if (said && m.kind !== 'level') line(said)
  }
  // The hovered place: an outline in the light brass, as the live panel's :hover.
  const hovered = o.hover ? o.hits?.find(h => h.id === o.hover) : undefined
  if (hovered) { roundRect(ctx, hovered.x - 1, hovered.y - 1, hovered.w + 2, hovered.h + 2, 13); ctx.lineWidth = 3; ctx.strokeStyle = C.brassHi; ctx.stroke() }
  // The foot, at the face's bottom.
  const use = o.keys?.use ?? 'E'
  const footLeft = m.kind === 'level' && m.status === 'works' ? (m.ms ? 'a bar is a pause length: taller is longer' : 'a level is a bar: taller is louder') : 'click or tap'
  text(ctx, footLeft, left, fy + fh - 26, 16, C.muted, 0.04, 'left')
  text(ctx, o.open ? '▲ ▼ ◀ ▶ keys too' : `${use} for the mouse`, left + inner, fy + fh - 26, 16, C.muted, 0.04, 'right')
  ctx.filter = 'none'
  return y
}

/** The panel's height for content ending at `contentEnd` (what paintFarPlate returns): the face's bottom, the foot. */
export function plateHeight(contentEnd: number): number {
  return Math.ceil(contentEnd + 14 + 48)
}

/** The lit edge's width outside the plate, and the plate's own corner (22 panel pixels), in metres. */
const EDGE_M = 0.035
const CORNER_M = 22 / PANEL_PX_PER_M

function roundedRectPath(path: THREE.Path, w: number, h: number, r: number): void {
  const x = -w / 2, y = -h / 2
  path.moveTo(x + r, y)
  path.lineTo(x + w - r, y)
  path.quadraticCurveTo(x + w, y, x + w, y + r)
  path.lineTo(x + w, y + h - r)
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  path.lineTo(x + r, y + h)
  path.quadraticCurveTo(x, y + h, x, y + h - r)
  path.lineTo(x, y + r)
  path.quadraticCurveTo(x, y, x + r, y)
}

/** A band around a plate of w by h metres: from its rounded edge to EDGE_M outside it. */
function edgeBand(w: number, h: number): THREE.ShapeGeometry {
  const outer = new THREE.Shape()
  roundedRectPath(outer, w + 2 * EDGE_M, h + 2 * EDGE_M, CORNER_M + EDGE_M)
  const hole = new THREE.Path()
  roundedRectPath(hole, w, h, CORNER_M)
  outer.holes.push(hole)
  return new THREE.ShapeGeometry(outer, 6)
}

export function StationFarPlate3D({ model, heightPx, visible, lit = false, playing = false, onPress }: { model: FarPlateModel; heightPx: number; visible: boolean; lit?: boolean; playing?: boolean; onPress?: () => void }) {
  const H = Math.max(200, Math.round(heightPx))
  // While its preview plays the edge shows and pulses (Architect, 5 Dec: so a playing station reads from across the room).
  const edgeMaterial = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const m = edgeMaterial.current
    if (!m) return
    const opacity = playing ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((clock.elapsedTime * Math.PI) / 1.2)) : 1
    if (m.opacity !== opacity) m.opacity = opacity
  })
  const band = useMemo(() => edgeBand(PANEL_WIDTH_PX / PANEL_PX_PER_M, H / PANEL_PX_PER_M), [H])
  useEffect(() => () => { band.dispose() }, [band])
  const canvas = useMemo(() => (typeof document === 'undefined' ? null : document.createElement('canvas')), [])
  const texture = useMemo(() => {
    if (!canvas) return null
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }, [canvas])
  const key = JSON.stringify([model, H])
  useEffect(() => {
    if (!canvas || !texture) return
    canvas.width = PANEL_WIDTH_PX * PX
    canvas.height = H * PX
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    paintFarPlate(ctx, model, H)
    texture.needsUpdate = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, canvas, texture])
  useEffect(() => () => { texture?.dispose() }, [texture])
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  if (!texture) return null
  const press = (event: ThreeEvent<MouseEvent>) => {
    if (!visibleRef.current || !onPress) return
    event.stopPropagation()
    onPress()
  }
  return (
    <group visible={visible}>
      <mesh onClick={press}>
        <planeGeometry args={[PANEL_WIDTH_PX / PANEL_PX_PER_M, H / PANEL_PX_PER_M]} />
        <meshBasicMaterial map={texture} transparent toneMapped={false} side={THREE.FrontSide} />
      </mesh>
      <mesh visible={lit || playing} geometry={band} position={[0, 0, 0.002]}>
        <meshBasicMaterial ref={edgeMaterial} color={model.accent} transparent toneMapped={false} side={THREE.FrontSide} />
      </mesh>
    </group>
  )
}
