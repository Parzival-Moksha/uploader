// ░▒▓ ACADEMY SKILL MAP ENGINE — draws the skill map on its own small WebGL canvas ▓▒░
// Plain three.js, no React: VillageAcademyMap.tsx creates one when the map opens and disposes it when
// it closes, so a closed map costs nothing. One render pass of five draw calls whatever the number of
// skills: stars, ring guides, lines (instanced), glows (instanced), and every node with its label and
// every lane name as instanced quads cut from one printed texture. Pulses, the flow along lit lines
// and the hover response run in the shaders from one time uniform; the CPU only eases the view and a
// handful of per-node numbers.

import * as THREE from 'three'
import { ACADEMY_KEY_COLOR, type AcademyIconPart, type AcademyKeyKind, type AcademyNodeLook } from '../../lib/village/village-academy'
import type { KeyState } from '../../lib/village/keychain'
import { loadSkillArt, skillArtCell } from '../../lib/village/skill-art'
import {
  LANE_NAME_SIZE,
  laneNameHalfWidth,
  ACADEMY_MAP,
  ACADEMY_MAP_LABEL_FONT_UNITS,
  ACADEMY_MAP_MIN_NAME_PX,
  clampMapView,
  crowdedMapLabels,
  fitMapView,
  fitMapViewInRect,
  frameMapNodes,
  mapLabelFontPx,
  nextSkillRingRadiusPx,
  pickMapNode,
  pinchMapView,
  placeMapCallout,
  placeSideCallout,
  resizeMapView,
  zoomAnchorForInsets,
  zoomMapView,
  type AcademyMapInsets,
  type AcademyMapLayout,
  type AcademyMapPattern,
  type AcademyMapPinch,
  type AcademyMapView,
  type MapCalloutRect,
} from '../../lib/village/academy-map'

export interface MapNodeSpec {
  id: string
  /** The label under the face. */
  name: string
  order: number
  xp: number
  color: string
  corners: number
  pattern: AcademyMapPattern
  icon: AcademyIconPart[] | null
  /** Each key the skill lists, and whether it is held: a held key's gem is lit. */
  keys: Array<{ kind: AcademyKeyKind; state: KeyState }>
  perk: boolean
  flag: boolean
  look: AcademyNodeLook
  /** Optional printed state label (e.g. 'TRIED' in browser-only hosted mode instead of 'VERIFIED'). */
  stateWord?: string
  /** Not on the picked agent's path: drawn faint, no glow ("click on Tyler and have the Tyler skills light up"). */
  dim?: boolean
}

export interface MapEngineHandlers {
  onHover: (id: string | null) => void
  onPick: (id: string) => void
  /** Fires when the player actively drags, pinches, wheels, or clicks +/- to move or zoom the map. */
  onUserMove?: () => void
}


// Board units.
const FACE = 1.5
const LABEL = { width: 2.5, height: 0.7, gap: 0.22 }
const TILE = { width: LABEL.width, height: FACE + LABEL.gap + LABEL.height }
/** From the node's centre (the face's centre) to the tile's centre. */
const TILE_OFFSET_Y = FACE / 2 - TILE.height / 2
const FONT = 'Bahnschrift, "Barlow Condensed", "Segoe UI", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
const LOCKED_SCALE = 0.9
/** A line between two skills, with its soft sides, is never thinner than this many of the screen's own pixels. */
const MIN_LINE_PX = 2.6
const HOVER_SCALE = 1.16
const FOV = 30
const FLASH_MS = 1700
/** A lane name's tile is this much bigger than a node's: the longest name fits at the one size they all have. */
const LANE_NAME_SCALE = 3
/** Zoomed out, a node never gets smaller on screen than this many pixels per board unit would make it. */
const MIN_NODE_PX = 25
/** Where a node's name stands, for finding names that cover each other. */
const LABEL_BOX = { width: LABEL.width, height: LABEL.height, drop: FACE / 2 + LABEL.gap + LABEL.height / 2, face: FACE * 0.43, slack: 0.16 }
/** The label's share of a tile, from its lower edge up (with half the gap: the key gems stand on the label's edge). */
const LABEL_SHARE = (LABEL.height + LABEL.gap) / TILE.height
const STATE_WORD: Record<AcademyNodeLook, string> = { locked: 'LOCKED', available: 'READY', claimed: 'CLAIMED', verified: 'VERIFIED' }

// ─── printing ───────────────────────────────────────────────────────────────

function shapePath(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, corners: number): void {
  ctx.beginPath()
  if (corners < 3) {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    return
  }
  // A little bigger than the circle it replaces, so every shape weighs the same; flat side down for even counts.
  const r = radius * (corners === 4 ? 1.12 : 1.06)
  const start = -Math.PI / 2 + (corners % 2 === 0 && corners !== 4 ? Math.PI / corners : 0)
  for (let i = 0; i < corners; i += 1) {
    const angle = start + (i * 2 * Math.PI) / corners
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

function drawPattern(ctx: CanvasRenderingContext2D, pattern: AcademyMapPattern, cx: number, cy: number, radius: number): void {
  const r = radius
  ctx.lineWidth = Math.max(1, r * 0.035)
  ctx.beginPath()
  switch (pattern) {
    case 'rings':
      for (let k = 1; k <= 4; k += 1) { ctx.moveTo(cx + (r * k) / 4.4, cy); ctx.arc(cx, cy, (r * k) / 4.4, 0, Math.PI * 2) }
      break
    case 'rays':
      for (let k = 0; k < 16; k += 1) {
        const a = (k * Math.PI) / 8
        ctx.moveTo(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55)
        ctx.lineTo(cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 1.1)
      }
      break
    case 'dots':
      for (let x = -4; x <= 4; x += 1) for (let y = -4; y <= 4; y += 1) {
        const px = cx + (x + (y % 2 ? 0.5 : 0)) * r * 0.27
        const py = cy + y * r * 0.24
        ctx.moveTo(px + r * 0.035, py)
        ctx.arc(px, py, r * 0.035, 0, Math.PI * 2)
      }
      break
    case 'stripes':
      for (let k = -8; k <= 8; k += 1) { ctx.moveTo(cx + k * r * 0.22 - r, cy + r); ctx.lineTo(cx + k * r * 0.22 + r, cy - r) }
      break
    case 'cells':
      for (let k = -4; k <= 4; k += 1) {
        ctx.moveTo(cx + k * r * 0.3, cy - r); ctx.lineTo(cx + k * r * 0.3, cy + r)
        ctx.moveTo(cx - r, cy + k * r * 0.3); ctx.lineTo(cx + r, cy + k * r * 0.3)
      }
      break
    case 'waves':
      for (let k = -4; k <= 4; k += 1) {
        const y = cy + k * r * 0.26
        ctx.moveTo(cx - r, y)
        for (let x = -r; x <= r; x += r / 10) ctx.lineTo(cx + x, y + Math.sin((x / r) * Math.PI * 3) * r * 0.07)
      }
      break
    case 'chevrons':
      for (let k = -4; k <= 5; k += 1) {
        const y = cy + k * r * 0.27
        ctx.moveTo(cx - r, y); ctx.lineTo(cx, y - r * 0.3); ctx.lineTo(cx + r, y)
      }
      break
  }
  ctx.stroke()
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: AcademyIconPart[], cx: number, cy: number, size: number, color: string, under: string | null): void {
  const scale = size / 24
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(scale, scale)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const paint = (stroke: string, width: number) => {
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    for (const [kind, attrs] of icon) {
      try {
        if (kind === 'path' && attrs.d) ctx.stroke(new Path2D(attrs.d))
        else if (kind === 'circle') { ctx.beginPath(); ctx.arc(Number(attrs.cx), Number(attrs.cy), Number(attrs.r), 0, Math.PI * 2); ctx.stroke() }
        else if (kind === 'rect') {
          const x = Number(attrs.x), y = Number(attrs.y), w = Number(attrs.width), h = Number(attrs.height), rx = Math.min(Number(attrs.rx) || 0, w / 2, h / 2)
          ctx.beginPath()
          ctx.moveTo(x + rx, y); ctx.arcTo(x + w, y, x + w, y + h, rx); ctx.arcTo(x + w, y + h, x, y + h, rx); ctx.arcTo(x, y + h, x, y, rx); ctx.arcTo(x, y, x + w, y, rx)
          ctx.closePath(); ctx.stroke()
        }
      } catch { /* a path the browser cannot read: skip that shape */ }
    }
  }
  if (under) paint(under, 4.4)
  paint(color, 1.9)
  ctx.restore()
}

function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number): number {
  ctx.font = `${weight} ${size}px ${FONT}`
  const width = ctx.measureText(text).width
  if (width > maxWidth && width > 0) {
    const shrunk = Math.max(1, Math.floor((size * maxWidth) / width))
    ctx.font = `${weight} ${shrunk}px ${FONT}`
    return shrunk
  }
  return size
}

/** How far a picture reaches past its frame: the narrow frames (diamond, pentagon) show all of it, smaller. */
function artSize(corners: number, radius: number): number {
  return radius * (corners === 4 ? 1.72 : corners === 5 ? 1.94 : 2.1)
}

/** The skill's own picture on the face (already clipped to its frame): grey while locked, in full colour once it is open. */
function drawArt(ctx: CanvasRenderingContext2D, art: HTMLImageElement, cell: { x: number; y: number; size: number }, cx: number, cy: number, radius: number, node: MapNodeSpec): void {
  const size = artSize(node.corners, radius)
  const reach = radius * 1.2
  ctx.fillStyle = '#0e1422' // the pictures' own background, so the sheet's edge never shows inside a wider frame
  ctx.fillRect(cx - reach, cy - reach, reach * 2, reach * 2)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(art, cell.x + 1, cell.y + 1, cell.size - 2, cell.size - 2, cx - size / 2, cy - size / 2, size, size)
  if (node.look === 'locked') {
    // Grey, but light: the picture over itself lifts its shapes off the dark, so a wallet and a note still differ at
    // the size of the whole map. Blending works in every browser; canvas filters do not (Safari).
    ctx.globalCompositeOperation = 'screen'
    ctx.drawImage(art, cell.x + 1, cell.y + 1, cell.size - 2, cell.size - 2, cx - size / 2, cy - size / 2, size, size)
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#808080'
    ctx.fillRect(cx - reach, cy - reach, reach * 2, reach * 2)
    ctx.globalCompositeOperation = 'source-over'
  } else if (node.look === 'claimed') {
    // Said, not checked yet: its lower half carries the lane's colour.
    ctx.globalAlpha = 0.38
    ctx.fillStyle = node.color
    ctx.fillRect(cx - reach, cy + radius * 0.25, reach * 2, reach)
    ctx.globalAlpha = 1
  }
}

/** One node's tile at (x, y): the face in its lane's shape and pattern, then the label with its key gems. `u`: pixels per board unit. Returns the printed name font height in board units. */
function drawNodeTile(ctx: CanvasRenderingContext2D, node: MapNodeSpec, x: number, y: number, u: number, art: HTMLImageElement | null): number {
  const w = TILE.width * u
  const face = FACE * u
  const cx = x + w / 2
  const cy = y + face / 2
  const radius = face * 0.43
  const { look, color } = node
  const locked = look === 'locked'
  const picture = art && skillArtCell(node.id)
  ctx.clearRect(x, y, w, TILE.height * u)

  ctx.save()
  shapePath(ctx, cx, cy, radius, node.corners)
  ctx.clip()
  ctx.fillStyle = locked ? '#161d2e' : '#0b1020'
  ctx.fillRect(cx - face / 2, cy - face / 2, face, face)
  if (art && picture) drawArt(ctx, art, picture, cx, cy, radius, node)
  else if (look === 'verified' || look === 'claimed') {
    const top = look === 'verified' ? cy - face / 2 : cy + radius * 0.08
    const fill = ctx.createRadialGradient(cx, cy - radius * 0.35, radius * 0.1, cx, cy, radius * 1.25)
    fill.addColorStop(0, '#ffffff')
    fill.addColorStop(0.42, color)
    fill.addColorStop(1, color)
    ctx.fillStyle = fill
    ctx.fillRect(cx - face / 2, top, face, cy + face / 2 - top)
  }
  // The lane's own texture: faint on a dark face, a shade darker on a lit one.
  if (!picture) {
    ctx.globalAlpha = locked ? 0.12 : look === 'verified' ? 0.16 : 0.2
    ctx.strokeStyle = look === 'verified' ? '#04101c' : locked ? '#94a3b8' : color
    drawPattern(ctx, node.pattern, cx, cy, radius)
    ctx.globalAlpha = 1
  }
  ctx.restore()

  if (picture && look === 'verified') {
    // Done is louder, never smaller: a disc of the lane's colour stands out behind the frame, the picture keeps its size.
    ctx.globalCompositeOperation = 'destination-over'
    ctx.beginPath()
    ctx.arc(cx, cy, face * 0.5, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
  }

  // The frame: dashed for an optional side skill, doubled for a flagship.
  shapePath(ctx, cx, cy, radius, node.corners)
  ctx.lineWidth = face * 0.045
  ctx.strokeStyle = locked ? '#56657e' : look === 'verified' ? '#ffffff' : color
  if (node.perk) ctx.setLineDash([face * 0.07, face * 0.05])
  ctx.stroke()
  ctx.setLineDash([])
  if (node.flag) {
    shapePath(ctx, cx, cy, radius + face * 0.055, node.corners)
    ctx.lineWidth = face * 0.018
    ctx.stroke()
  }

  const ink = locked ? '#a3b0c6' : look === 'available' ? color : look === 'claimed' ? '#ffffff' : '#06121f'
  if (picture) { /* the picture says it */ }
  else if (node.icon?.length) drawIcon(ctx, node.icon, cx, cy, face * 0.46, ink, look === 'claimed' ? '#0b1020' : null)
  else {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 ${Math.round(face * 0.4)}px ${FONT}`
    if (look === 'claimed') { ctx.lineWidth = face * 0.06; ctx.strokeStyle = '#0b1020'; ctx.strokeText(String(node.order), cx, cy + face * 0.02) }
    ctx.fillStyle = ink
    ctx.fillText(String(node.order), cx, cy + face * 0.02)
  }


  // The label.
  const lh = LABEL.height * u
  const ly = y + (FACE + LABEL.gap) * u
  const pad = Math.max(2, u * 0.03)
  const r = lh * 0.28
  ctx.beginPath()
  ctx.moveTo(x + pad + r, ly + pad)
  ctx.arcTo(x + w - pad, ly + pad, x + w - pad, ly + lh - pad, r)
  ctx.arcTo(x + w - pad, ly + lh - pad, x + pad, ly + lh - pad, r)
  ctx.arcTo(x + pad, ly + lh - pad, x + pad, ly + pad, r)
  ctx.arcTo(x + pad, ly + pad, x + w - pad, ly + pad, r)
  ctx.closePath()
  ctx.fillStyle = locked ? 'rgba(17,21,30,0.86)' : 'rgba(8,12,24,0.92)'
  ctx.fill()
  ctx.lineWidth = Math.max(1.5, u * 0.022)
  ctx.strokeStyle = locked ? '#4a556a' : color
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const name = node.name.toUpperCase()
  const nameFontPx = fit(ctx, name, 700, Math.round(lh * 0.45), w - u * 0.26)
  ctx.fillStyle = locked ? '#9aa6bc' : '#f8fafc'
  ctx.fillText(name, cx, ly + lh * 0.42)
  ctx.font = `600 ${Math.round(lh * 0.24)}px ${FONT}`
  ctx.fillStyle = locked ? '#79849a' : color
  const xp = node.xp ? `  ·  ${look === 'available' ? '+' : ''}${node.xp} XP` : ''
  const stateWord = node.stateWord || STATE_WORD[look]
  ctx.fillText(`${stateWord}${look === 'verified' ? ' ✓' : ''}${xp}`, cx, ly + lh * 0.79)

  // Its keys: gems sitting cleanly above the plate's upper edge (clear of the letters below).
  const gems = node.keys.slice(0, 8)
  const gemR = u * 0.072
  gems.forEach(({ kind, state }, index) => {
    const gx = cx + (index - (gems.length - 1) / 2) * gemR * 2.5
    const gy = ly - gemR * 0.45
    const color = ACADEMY_KEY_COLOR[kind]
    if (state === 'have') {
      // A key you hold: lit, with a halo and a white rim.
      const halo = ctx.createRadialGradient(gx, gy, gemR * 0.4, gx, gy, gemR * 2.1)
      halo.addColorStop(0, `${color}cc`)
      halo.addColorStop(1, `${color}00`)
      ctx.fillStyle = halo
      ctx.fillRect(gx - gemR * 2.1, gy - gemR * 2.1, gemR * 4.2, gemR * 4.2)
    }
    ctx.beginPath()
    ctx.arc(gx, gy, state === 'have' ? gemR * 1.12 : gemR, 0, Math.PI * 2)
    // Missing: a dim outline only. Unknown: as it was before the keychain knew.
    ctx.fillStyle = state === 'missing' ? '#0b1020' : color
    ctx.globalAlpha = state === 'have' ? 1 : state === 'missing' ? 0.9 : locked ? 0.55 : 0.85
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.lineWidth = Math.max(1, u * (state === 'have' ? 0.024 : 0.014))
    ctx.strokeStyle = state === 'have' ? '#ffffff' : state === 'missing' ? `${color}88` : '#05070d'
    ctx.stroke()
  })
  return nameFontPx / Math.max(1, u)
}

function drawLaneTile(ctx: CanvasRenderingContext2D, name: string, color: string, x: number, y: number, u: number): void {
  const w = TILE.width * u
  const h = TILE.height * u
  ctx.clearRect(x, y, w, h)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const text = name.toUpperCase()
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(u * 0.04)}px` } catch { /* older browsers */ }
  fit(ctx, text, 700, Math.round((u * LANE_NAME_SIZE) / LANE_NAME_SCALE), w - u * 0.06)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.9
  ctx.fillText(text, x + w / 2, y + h / 2)
  ctx.globalAlpha = 1
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px' } catch { /* older browsers */ }
}

/** What a node's tile shows: when this changes, the tile is printed again. */
function tileSignature(spec: MapNodeSpec): string {
  return `${spec.look}|${spec.stateWord || ''}|${spec.keys.map(key => key.state[0]).join('')}`
}

// ─── shaders ────────────────────────────────────────────────────────────────

const TILE_VERTEX = /* glsl */ `
  attribute vec3 aPos;
  attribute vec4 aRect;
  attribute float aScale;
  attribute float aBright;
  attribute float aName;
  varying vec2 vUv;
  varying float vBright;
  varying float vUp;
  varying float vName;
  uniform vec2 uTile;
  uniform float uOffsetY;
  uniform float uZoom;
  void main() {
    vUv = aRect.xy + uv * aRect.zw;
    vBright = aBright;
    vUp = uv.y;
    vName = aName;
    // A negative scale marks a lane's name: it keeps its size on the board.
    float size = aScale < 0.0 ? -aScale : aScale * uZoom;
    vec3 p = aPos + vec3((position.xy * uTile + vec2(0.0, uOffsetY)) * size, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
const TILE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uFade;
  uniform float uLabelShare;
  varying vec2 vUv;
  varying float vBright;
  varying float vUp;
  varying float vName;
  void main() {
    // A name that would cover its neighbours is left out until there is room.
    if (vName < 0.5 && vUp < uLabelShare) discard;
    vec4 c = texture2D(uMap, vUv);
    if (c.a < 0.01) discard;
    gl_FragColor = vec4(c.rgb * vBright, c.a * uFade);
    #include <colorspace_fragment>
  }
`
const GLOW_VERTEX = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aColor;
  attribute vec4 aGlow; // size, steady, pulse, boost
  varying vec2 vUv;
  varying vec3 vColor;
  uniform float uTime;
  uniform float uZoom;
  void main() {
    vUv = uv;
    float wave = 0.5 + 0.5 * sin(uTime * 3.2 + aPos.x * 0.7 + aPos.y * 0.9);
    float strength = aGlow.y + aGlow.z * wave + aGlow.w;
    vColor = aColor * strength;
    float size = aGlow.x * uZoom * (1.0 + 0.12 * aGlow.z * wave + 0.5 * min(aGlow.w, 2.0));
    vec3 p = aPos + vec3(position.xy * size, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
const GLOW_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  uniform float uFade;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    vec3 c = vColor * a * a * uFade;
    gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
  }
`
const LINE_VERTEX = /* glsl */ `
  attribute vec4 aEnds;  // from.xy, to.xy
  attribute vec4 aColor; // rgb, strength
  attribute float aWidth;
  uniform float uLineMin;
  varying vec2 vAt;
  varying vec4 vColor;
  varying float vLength;
  void main() {
    vec2 a = aEnds.xy;
    vec2 b = aEnds.zw;
    vec2 along = b - a;
    vLength = length(along);
    vec2 normal = vLength > 0.0001 ? vec2(-along.y, along.x) / vLength : vec2(0.0, 1.0);
    vAt = vec2(position.x + 0.5, position.y * 2.0);
    vColor = aColor;
    vec2 p = a + along * (position.x + 0.5) + normal * position.y * max(aWidth, uLineMin);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, -0.12, 1.0);
  }
`
const LINE_FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying vec4 vColor;
  varying float vLength;
  uniform float uTime;
  uniform float uFade;
  void main() {
    float edge = 1.0 - smoothstep(0.35, 1.0, abs(vAt.y));
    // Lit lines carry a slow light from what is done to what it opens.
    float flow = 0.72 + 0.28 * sin(vAt.x * vLength * 2.4 - uTime * 2.6);
    float strength = vColor.a > 0.5 ? vColor.a * flow : vColor.a;
    gl_FragColor = vec4(vColor.rgb, edge * strength * uFade);
    #include <colorspace_fragment>
  }
`

// ─── the engine ─────────────────────────────────────────────────────────────

const LOOK_BRIGHT: Record<AcademyNodeLook, number> = { locked: 0.9, available: 1, claimed: 1, verified: 1.08 }
/** Linear brightness factor for skills off the chosen agent path: dimmer than the active path, yet clearly visible and readable. */
export const DIM_NODE_BRIGHT = 0.35
/** Opaque themed surfaces per Oasis UI kit style so floating callout pills never bleed over nodes beneath them. */
const CALLOUT_BG: Record<string, string> = {
  glass: 'rgba(12, 16, 28, 0.92)',
  forged: '#1c1710',
  parchment: '#f4ead0',
  terminal: '#050b07',
}
/** size, steady, pulse */
const LOOK_GLOW: Record<AcademyNodeLook, [number, number, number]> = { locked: [0, 0, 0], available: [2.5, 0.1, 0.34], claimed: [2.6, 0.3, 0], verified: [3.3, 0.72, 0] }

export class AcademyMapEngine {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 2000)
  private canvas: HTMLCanvasElement
  private handlers: MapEngineHandlers
  private raf = 0
  private active = true
  private disposed = false
  private startedAt = performance.now()
  private lastFrame = performance.now()
  private frame = 0
  private size = { width: 1, height: 1 }

  private layout: AcademyMapLayout | null = null
  private specs: MapNodeSpec[] = []
  private indexOf = new Map<string, number>()
  private looksKey = ''
  private flashKey = ''
  private flashes = new Map<number, number>()
  /** The look each node's tile was last printed with. */
  private printed: string[] = []
  /** Exact printed name letter height in board units per node (returned by drawNodeTile). */
  private nameFontUnits: number[] = []
  /** Whether each node's inline WebGL name plate is currently visible (>= 11 px and uncrowded). */
  private nameVisible: boolean[] = []
  private calloutHost: HTMLDivElement | null = null
  private calloutPills: Array<{ root: HTMLDivElement; tag: HTMLSpanElement; title: HTMLDivElement; meta: HTMLDivElement; key: string }> = []
  private focusRing: HTMLDivElement | null = null
  private focusSvg: SVGSVGElement | null = null
  private focusLine: SVGLineElement | null = null
  private focusDot: SVGCircleElement | null = null
  private kitStyle = 'glass'
  /** The sheet with every skill's picture, once it is here; until then the line icons stand in. */
  private art: HTMLImageElement | null = null

  private atlas: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; cols: number; u: number; tileW: number; tileH: number } | null = null
  private tiles: THREE.Mesh | null = null
  private glows: THREE.Mesh | null = null
  private lines: THREE.Mesh | null = null
  private guides: THREE.LineSegments | null = null
  private stars: THREE.Points | null = null
  private uniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uZoom: { value: 1 }, uLineMin: { value: 0 } }

  private view: AcademyMapView = { x: 0, y: 0, span: 40 }
  private goal: AcademyMapView = { x: 0, y: 0, span: 40 }
  private fitSpan = 0
  private insets: AcademyMapInsets = { left: 0, top: 0, right: 0, bottom: 0 }
  private parallax = { x: 0, y: 0, goalX: 0, goalY: 0 }
  private drag: { id: number; x: number; y: number; moved: boolean; at: number } | null = null
  /** The fingers (or the mouse) on the board right now; two of them pinch. */
  private pointers = new Map<number, { x: number; y: number }>()
  private pinch: AcademyMapPinch | null = null
  /** The visitor put the board where it is: a change of size leaves it there. */
  private moved = false
  /** Pixels per board unit the visitor last zoomed to: kept through a size whose zoom limit cannot show it. */
  private chosen = 0
  /** The last real height of the canvas (a hidden one is 0 high). */
  private lastHeight = 0
  private declutter = false
  private crowdedAt = 0
  private namesPxAt = 0
  private velocity = { x: 0, y: 0 }
  private hovered: string | null = null
  private selected: string | null = null
  private tapped: string | null = null
  private focusId: string | null = null
  private scales: Float32Array = new Float32Array(0)
  private scaleGoals: Float32Array = new Float32Array(0)
  private busyUntil = 0
  /** For measurements: frames drawn and the time spent drawing them. */
  stats = { frames: 0, ms: 0 }

  constructor(canvas: HTMLCanvasElement, handlers: MapEngineHandlers) {
    this.canvas = canvas
    this.handlers = handlers
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerUp)
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('dblclick', this.onDoubleClick)
    this.raf = requestAnimationFrame(this.tick)
  }

  setActive(active: boolean): void {
    if (this.disposed || this.active === active) return
    this.active = active
    if (active) {
      this.lastFrame = performance.now()
      this.wake(200)
      this.raf = requestAnimationFrame(this.tick)
    } else {
      cancelAnimationFrame(this.raf)
      this.pointers.clear()
      this.drag = this.pinch = null
      this.velocity = { x: 0, y: 0 }
    }
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    const canvas = this.canvas
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointermove', this.onPointerMove)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointercancel', this.onPointerUp)
    canvas.removeEventListener('pointerleave', this.onPointerLeave)
    canvas.removeEventListener('wheel', this.onWheel)
    canvas.removeEventListener('dblclick', this.onDoubleClick)
    this.clearBoard()
    this.calloutHost?.remove()
    this.calloutHost = null
    this.calloutPills = []
    this.focusRing = null
    this.focusSvg = null
    this.focusLine = null
    this.focusDot = null
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }

  resize(width: number, height: number): void {
    this.size = { width: Math.max(1, width), height: Math.max(1, height) }
    if (height > 1) {
      if (this.moved && this.layout && this.lastHeight > 1 && this.lastHeight !== height) {
        this.goal = resizeMapView(this.goal, this.chosen, height, this.layout.radius, this.maxSpan())
        this.view = { ...this.goal }
      }
      this.lastHeight = height
    }
    this.renderer.setSize(this.size.width, this.size.height, false)
    this.camera.aspect = this.size.width / this.size.height
    this.camera.updateProjectionMatrix()
    this.wake()
  }

  /** Unobstructed canvas margins (e.g. space kept clear of overlays like the agent list). */
  setInsets(insets: Partial<AcademyMapInsets>): void {
    this.insets = {
      left: Math.max(0, insets.left || 0),
      top: Math.max(0, insets.top || 0),
      right: Math.max(0, insets.right || 0),
      bottom: Math.max(0, insets.bottom || 0),
    }
  }

  /** The visitor moved or zoomed the board: from here on a change of size leaves it to them. */
  private took(zoomed: boolean): void {
    if (zoomed || !this.moved) this.chosen = this.size.height / this.goal.span
    this.moved = true
    this.handlers.onUserMove?.()
  }

  /** Whether the visitor moved or zoomed the board since it was last framed. */
  isMoved(): boolean {
    return this.moved
  }

  /** Leave out names that would cover a lit node or another name (they come back as you zoom in). */
  setDeclutter(on: boolean): void {
    this.declutter = on
    this.crowdedAt = 0
    this.wake()
  }

  /** Maximum allowed zoom-out span: always allows the fitted whole-wheel span (e.g. narrow phones). */
  private maxSpan(): number {
    return Math.max((this.layout?.radius || 1) * 2.6, this.fitSpan, this.goal.span, this.view.span)
  }

  /** The whole board in view, respecting any overlay insets. */
  fit(): void {
    if (!this.layout) return
    this.moved = false
    const hasInsets = this.insets.left > 0 || this.insets.top > 0 || this.insets.right > 0 || this.insets.bottom > 0
    this.goal =
      hasInsets && this.size.width > 1 && this.size.height > 1
        ? fitMapViewInRect(this.layout, this.size, this.insets)
        : fitMapView(this.layout.radius)
    this.fitSpan = Math.max(this.fitSpan, this.goal.span)
    this.wake()
  }

  /** Frame a set of nodes (or the whole wheel when null) inside the unobstructed canvas area. */
  frameNodes(
    ids: readonly string[] | null,
    options: { immediate?: boolean; maxSpan?: number; minSpan?: number; pad?: number } = {},
  ): void {
    if (!this.layout) return
    const target =
      ids && ids.length
        ? frameMapNodes(this.layout, ids, this.size, this.insets, options)
        : fitMapViewInRect(this.layout, this.size, this.insets)
    this.moved = false
    this.goal = target
    this.fitSpan = Math.max(this.fitSpan, target.span)
    if (options.immediate) {
      this.view = { ...target, span: target.span * 1.12 }
    }
    this.wake()
  }

  zoomBy(delta: number): void {
    if (this.layout) {
      const { px, py } = zoomAnchorForInsets(this.size, this.insets)
      this.goal = zoomMapView(this.goal, delta, px, py, this.layout.radius, this.maxSpan())
      this.took(true)
    }
    this.wake()
  }

  /** The node whose sheet is open: it stays raised. */
  setSelected(id: string | null): void {
    if (id === this.selected) return
    this.selected = id
    this.applyScaleGoals()
  }

  /** The chosen agent's next skill: shows a readable name pill when zoomed out. */
  setFocus(id: string | null): void {
    if (id === this.focusId) return
    this.focusId = id
    this.crowdedAt = 0
    this.namesPxAt = 0
    this.wake()
  }

  /** Active Oasis UI kit style for readable zoomed-out callout pills. */
  setKitStyle(style: string): void {
    if (!style || style === this.kitStyle) return
    this.kitStyle = style
    for (const pill of this.calloutPills) {
      pill.root.dataset.kitStyle = style
      pill.root.style.background = CALLOUT_BG[style] || CALLOUT_BG.forged
      pill.root.style.backdropFilter = style === 'glass' ? 'blur(10px)' : ''
    }
  }

  getView(): AcademyMapView {
    return { ...this.view }
  }

  /** Where a node is on the canvas, in CSS pixels (playtests click there). */
  screenOf(id: string): { x: number; y: number } | null {
    const node = this.layout?.nodes.find(item => item.id === id)
    if (!node) return null
    const point = new THREE.Vector3(node.x, node.y, 0).project(this.camera)
    return { x: ((point.x + 1) / 2) * this.size.width, y: ((1 - point.y) / 2) * this.size.height }
  }

  /**
   * The board and everyone's looks. A new layout (another set of skills) rebuilds everything and fits the
   * view; new looks only reprint the texture and reset the glows. `flashKey`: whose progress this is; a
   * node that lights up for the same trainee flashes.
   */
  setBoard(layout: AcademyMapLayout, specs: MapNodeSpec[], flashKey: string): void {
    // A dim change re-applies the looks (the printed tiles themselves don't change).
    const looksKey = specs.map(spec => `${tileSignature(spec)}${spec.dim ? '~' : ''}`).join(',')
    if (layout !== this.layout) {
      this.clearBoard()
      this.layout = layout
      this.specs = specs
      this.indexOf = new Map(layout.nodes.map((node, index) => [node.id, index]))
      this.build()
      // The whole circle (the owner, 30 Nov: "by default zoomed out to where you see the entire circle").
      const opening = fitMapView(layout.radius)
      // Arrive from a little further out.
      this.view = { ...opening, span: opening.span * 1.25 }
      this.goal = opening
      this.fitSpan = opening.span
      this.moved = false
      this.tapped = null
      this.flashes.clear()
      this.crowdedAt = 0
      this.namesPxAt = 0
    } else {
      const before = this.specs
      this.specs = specs
      if (looksKey !== this.looksKey) {
        if (flashKey === this.flashKey) {
          const now = performance.now()
          const was = new Map(before.map(spec => [spec.id, spec.look]))
          for (const spec of specs) {
            const index = this.indexOf.get(spec.id)
            if (index !== undefined && was.get(spec.id) !== spec.look && (spec.look === 'verified' || spec.look === 'claimed')) this.flashes.set(index, now)
          }
        }
        this.print()
        this.applyLooks()
      }
    }
    this.looksKey = looksKey
    this.flashKey = flashKey
    this.wake()
  }

  // ── building ──

  private clearBoard(): void {
    for (const object of [this.tiles, this.glows, this.lines, this.guides, this.stars]) {
      if (!object) continue
      this.scene.remove(object)
      object.geometry.dispose()
      ;(object.material as THREE.Material).dispose()
    }
    this.tiles = this.glows = this.lines = null
    this.guides = null
    this.stars = null
    this.atlas?.texture.dispose()
    this.atlas = null
    this.printed = []
    this.nameFontUnits = []
    this.nameVisible = []
    for (const pill of this.calloutPills) pill.root.style.display = 'none'
    if (this.focusRing) this.focusRing.style.display = 'none'
    if (this.focusSvg) this.focusSvg.style.display = 'none'
  }

  private specOf(id: string): MapNodeSpec | undefined {
    return this.specs.find(spec => spec.id === id)
  }

  private build(): void {
    const layout = this.layout
    if (!layout) return
    const count = layout.nodes.length
    const laneCount = layout.lanes.length
    const max = Math.min(4096, this.renderer.capabilities.maxTextureSize)

    // The texture: as sharp as fits.
    const tiles = count + laneCount
    let u = 48
    let cols = 1
    // ...and no bigger than about 8 million pixels: it is printed and uploaded when a skill changes.
    for (const candidate of [176, 144, 128, 112, 96, 80, 64, 48]) {
      const tileW = Math.ceil(TILE.width * candidate) + 4
      const tileH = Math.ceil(TILE.height * candidate) + 4
      cols = Math.max(1, Math.floor(max / tileW))
      u = candidate
      const rows = Math.ceil(tiles / cols)
      if (rows * tileH <= max && Math.min(cols, tiles) * tileW * rows * tileH <= 8_400_000) break
    }
    const tileW = Math.ceil(TILE.width * u) + 4
    const tileH = Math.ceil(TILE.height * u) + 4
    cols = Math.min(cols, tiles)
    const canvas = document.createElement('canvas')
    canvas.width = cols * tileW
    canvas.height = Math.ceil(tiles / cols) * tileH
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    this.atlas = { canvas, texture, cols, u, tileW, tileH }

    const quad = new THREE.PlaneGeometry(1, 1)
    const instanced = (n: number) => {
      const geometry = new THREE.InstancedBufferGeometry()
      geometry.index = quad.index
      geometry.setAttribute('position', quad.getAttribute('position'))
      geometry.setAttribute('uv', quad.getAttribute('uv'))
      geometry.instanceCount = n
      return geometry
    }

    // Lines.
    const edges = layout.edges
    const lineGeometry = instanced(edges.length)
    lineGeometry.setAttribute('aEnds', new THREE.InstancedBufferAttribute(new Float32Array(edges.length * 4), 4))
    lineGeometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(edges.length * 4), 4))
    lineGeometry.setAttribute('aWidth', new THREE.InstancedBufferAttribute(new Float32Array(edges.length), 1))
    const at = new Map(layout.nodes.map(node => [node.id, node]))
    edges.forEach((edge, index) => {
      const a = at.get(edge.from)
      const b = at.get(edge.to)
      if (a && b) (lineGeometry.getAttribute('aEnds') as THREE.InstancedBufferAttribute).setXYZW(index, a.x, a.y, b.x, b.y)
    })
    this.lines = new THREE.Mesh(lineGeometry, new THREE.ShaderMaterial({
      vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
    }))
    this.lines.renderOrder = 2

    // Glows.
    const glowGeometry = instanced(count)
    glowGeometry.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3))
    glowGeometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3))
    glowGeometry.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4))
    this.glows = new THREE.Mesh(glowGeometry, new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    }))
    this.glows.renderOrder = 3

    // Nodes and lane names.
    const tileGeometry = instanced(tiles)
    const pos = new THREE.InstancedBufferAttribute(new Float32Array(tiles * 3), 3)
    const rect = new THREE.InstancedBufferAttribute(new Float32Array(tiles * 4), 4)
    const scale = new THREE.InstancedBufferAttribute(new Float32Array(tiles), 1)
    const bright = new THREE.InstancedBufferAttribute(new Float32Array(tiles), 1)
    const names = new THREE.InstancedBufferAttribute(new Float32Array(tiles).fill(1), 1)
    for (let index = 0; index < tiles; index += 1) {
      const tx = (index % cols) * tileW + 2
      const ty = Math.floor(index / cols) * tileH + 2
      rect.setXYZW(index, tx / canvas.width, 1 - (ty + TILE.height * u) / canvas.height, (TILE.width * u) / canvas.width, (TILE.height * u) / canvas.height)
      scale.setX(index, 1)
      bright.setX(index, 1)
    }
    layout.lanes.forEach((lane, index) => {
      // A lane name is a tile too: centred on its place (undo the node tile's offset), a little bigger.
      pos.setXYZ(count + index, lane.x, lane.y - TILE_OFFSET_Y * LANE_NAME_SCALE, 0)
      scale.setX(count + index, -LANE_NAME_SCALE)
    })
    tileGeometry.setAttribute('aPos', pos)
    tileGeometry.setAttribute('aRect', rect)
    tileGeometry.setAttribute('aScale', scale)
    tileGeometry.setAttribute('aBright', bright)
    tileGeometry.setAttribute('aName', names)
    this.tiles = new THREE.Mesh(tileGeometry, new THREE.ShaderMaterial({
      vertexShader: TILE_VERTEX, fragmentShader: TILE_FRAGMENT, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { ...this.uniforms, uMap: { value: texture }, uTile: { value: new THREE.Vector2(TILE.width, TILE.height) }, uOffsetY: { value: TILE_OFFSET_Y }, uLabelShare: { value: LABEL_SHARE } },
    }))
    this.tiles.renderOrder = 4
    this.scales = new Float32Array(count).fill(1)
    this.scaleGoals = new Float32Array(count).fill(1)

    // Ring guides: one circle per tier.
    const ringPoints: number[] = []
    for (const radius of layout.rings) {
      if (radius <= 0) continue
      const steps = 96
      for (let k = 0; k < steps; k += 1) {
        const a = (k * 2 * Math.PI) / steps
        const b = ((k + 1) * 2 * Math.PI) / steps
        const { x: wide, y: high } = layout.stretch
        ringPoints.push(Math.cos(a) * radius * wide, Math.sin(a) * radius * high, -0.3, Math.cos(b) * radius * wide, Math.sin(b) * radius * high, -0.3)
      }
    }
    const guideGeometry = new THREE.BufferGeometry()
    guideGeometry.setAttribute('position', new THREE.Float32BufferAttribute(ringPoints, 3))
    this.guides = new THREE.LineSegments(guideGeometry, new THREE.LineBasicMaterial({ color: 0x8aa0c8, transparent: true, opacity: 0.1, depthTest: false }))
    this.guides.renderOrder = 1

    // Stars far behind the board: they move less than it does, which is the depth you feel when you drag.
    const starCount = 420
    const starPositions = new Float32Array(starCount * 3)
    let seed = 7
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    for (let k = 0; k < starCount; k += 1) {
      const radius = Math.sqrt(random()) * layout.radius * 2.6
      const angle = random() * Math.PI * 2
      starPositions.set([Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - random() * 60], k * 3)
    }
    const starGeometry = new THREE.BufferGeometry()
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    this.stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0xbcd0ff, size: 0.22, sizeAttenuation: true, transparent: true, opacity: 0.55, depthTest: false }))
    this.stars.renderOrder = 0

    for (const object of [this.stars, this.guides, this.lines, this.glows, this.tiles]) {
      object.frustumCulled = false
      this.scene.add(object)
    }
    quad.dispose()
    this.print()
    this.applyLooks()
    if (!this.art) void loadSkillArt().then(art => {
      if (!art || this.disposed || this.art) return
      this.art = art
      if (this.layout) { this.print(true); this.wake() }
    })
    // The page's display font may arrive after the first print.
    const wanted = `700 32px ${FONT}`
    try {
      if (document.fonts?.check && !document.fonts.check(wanted)) void document.fonts.load(wanted).then(() => { if (!this.disposed && this.layout === layout) { this.print(true); this.wake() } }).catch(() => {})
    } catch { /* unknown family: print with what there is */ }
  }

  private print(all_ = false): void {
    const atlas = this.atlas
    const layout = this.layout
    if (!atlas || !layout) return
    const ctx = atlas.canvas.getContext('2d')
    if (!ctx) return
    const place = (index: number) => ({ x: (index % atlas.cols) * atlas.tileW + 2, y: Math.floor(index / atlas.cols) * atlas.tileH + 2 })
    // Only what changed is drawn again: one skill lighting up is one tile.
    const all = this.printed.length !== layout.nodes.length || all_
    layout.nodes.forEach((node, index) => {
      const spec = this.specOf(node.id)
      if (!spec || (!all && this.printed[index] === tileSignature(spec))) return
      const { x, y } = place(index)
      this.nameFontUnits[index] = drawNodeTile(ctx, spec, x, y, atlas.u, this.art)
      this.printed[index] = tileSignature(spec)
    })
    this.crowdedAt = 0
    this.namesPxAt = 0
    if (all) layout.lanes.forEach((lane, index) => {
      const { x, y } = place(layout.nodes.length + index)
      const color = this.specs.find(spec => layout.nodes.find(node => node.id === spec.id)?.lane === lane.id)?.color || '#94a3b8'
      drawLaneTile(ctx, lane.name, color, x, y, atlas.u)
    })
    atlas.texture.needsUpdate = true
  }

  /** Positions, glows, line colours and resting sizes from the looks. */
  private applyLooks(): void {
    const layout = this.layout
    if (!layout || !this.tiles || !this.glows || !this.lines) return
    const pos = this.tiles.geometry.getAttribute('aPos') as THREE.InstancedBufferAttribute
    const bright = this.tiles.geometry.getAttribute('aBright') as THREE.InstancedBufferAttribute
    const glowPos = this.glows.geometry.getAttribute('aPos') as THREE.InstancedBufferAttribute
    const glowColor = this.glows.geometry.getAttribute('aColor') as THREE.InstancedBufferAttribute
    const glow = this.glows.geometry.getAttribute('aGlow') as THREE.InstancedBufferAttribute
    const color = new THREE.Color()
    layout.nodes.forEach((node, index) => {
      const spec = this.specOf(node.id)
      const look = spec?.look || 'locked'
      const dim = spec?.dim === true
      // What is done stands a little nearer: it slides more when the view tilts; a faint one sinks back.
      const z = dim ? -0.3 : look === 'verified' ? 0.45 : look === 'claimed' ? 0.25 : 0
      pos.setXYZ(index, node.x, node.y, z)
      bright.setX(index, LOOK_BRIGHT[look] * (dim ? DIM_NODE_BRIGHT : 1))
      glowPos.setXYZ(index, node.x, node.y, z - 0.05)
      // The glow shader writes its colour as it is (no conversion): hand it the colour as the screen means it.
      color.set(spec?.color || '#94a3b8').convertLinearToSRGB()
      glowColor.setXYZ(index, color.r, color.g, color.b)
      const [size, steady, pulse] = dim ? [0, 0, 0] : LOOK_GLOW[look]
      glow.setXYZW(index, size, steady, pulse, 0)
    })
    pos.needsUpdate = bright.needsUpdate = glowPos.needsUpdate = glowColor.needsUpdate = glow.needsUpdate = true
    this.applyLines()
    this.applyScaleGoals()
  }

  private applyLines(): void {
    const layout = this.layout
    if (!layout || !this.lines) return
    const colors = this.lines.geometry.getAttribute('aColor') as THREE.InstancedBufferAttribute
    const widths = this.lines.geometry.getAttribute('aWidth') as THREE.InstancedBufferAttribute
    const color = new THREE.Color()
    layout.edges.forEach((edge, index) => {
      const from = this.specOf(edge.from)
      const to = this.specOf(edge.to)
      const touched = this.hovered !== null && (edge.from === this.hovered || edge.to === this.hovered)
      if (from?.dim || to?.dim) {
        // Off the picked agent's path: dimmer than the active path, yet still clearly visible.
        color.set('#64748b')
        colors.setXYZW(index, color.r, color.g, color.b, edge.kind === 'need' ? 0.4 : 0.26)
        widths.setX(index, 0.07)
        return
      }
      const done = from?.look === 'verified' ? 1 : from?.look === 'claimed' ? 0.62 : 0
      if (done > 0 && to && to.look !== 'locked') {
        color.set(to.color)
        colors.setXYZW(index, color.r, color.g, color.b, Math.min(1, done + (touched ? 0.3 : 0)))
        widths.setX(index, edge.kind === 'need' ? 0.16 : 0.11)
      } else {
        color.set(touched ? (to?.color || '#cbd5e1') : edge.kind === 'need' ? '#7486a8' : '#56627a')
        colors.setXYZW(index, color.r, color.g, color.b, touched || edge.kind === 'need' ? 0.5 : 0.3)
        widths.setX(index, edge.kind === 'need' ? 0.1 : 0.07)
      }
    })
    colors.needsUpdate = widths.needsUpdate = true
    this.wake()
  }

  private applyScaleGoals(): void {
    const layout = this.layout
    if (!layout) return
    layout.nodes.forEach((node, index) => {
      const look = this.specOf(node.id)?.look || 'locked'
      const rest = look === 'locked' ? LOCKED_SCALE : 1
      this.scaleGoals[index] = node.id === this.hovered || node.id === this.selected ? rest * HOVER_SCALE : rest
    })
    this.crowdedAt = 0
    this.namesPxAt = 0
    this.wake()
  }

  /** Which names stand: inline plates only draw when rendered letters are >= 11 px high (and uncrowded). */
  private applyNames(size: number, pxPerUnit: number): void {
    const layout = this.layout
    if (!layout || !this.tiles) return
    if (Math.abs(size - this.crowdedAt) < 0.01 && Math.abs(pxPerUnit - this.namesPxAt) < 0.25) return
    this.crowdedAt = size
    this.namesPxAt = pxPerUnit
    const names = this.tiles.geometry.getAttribute('aName') as THREE.InstancedBufferAttribute
    const hidden = this.declutter
      ? crowdedMapLabels(layout.nodes.map(node => {
        const spec = this.specOf(node.id)
        const raised = node.id === this.hovered || node.id === this.selected || node.id === this.focusId
        return { x: node.x, y: node.y, dim: spec?.dim === true && !raised, rank: raised ? 3 : spec?.dim ? 0 : spec?.look === 'locked' ? 1 : 2 }
      }), size, LABEL_BOX)
      : null
    layout.nodes.forEach((node, index) => {
      const spec = this.specOf(node.id)
      const rest = (spec?.look || 'locked') === 'locked' ? LOCKED_SCALE : 1
      const fontUnits = this.nameFontUnits[index] || ACADEMY_MAP_LABEL_FONT_UNITS
      const fontPx = mapLabelFontPx(pxPerUnit, size, rest, fontUnits)
      const raised = node.id === this.hovered || node.id === this.selected || node.id === this.focusId
      const visible = fontPx >= ACADEMY_MAP_MIN_NAME_PX && (!hidden?.has(index) || raised)
      this.nameVisible[index] = visible
      names.setX(index, visible ? 1 : 0)
    })
    names.needsUpdate = true
  }

  /** Ensure the lightweight DOM layer exists for zoomed-out readable callout pills, next-skill ring, and leader line. */
  private ensureCalloutLayer(): void {
    if (this.calloutHost) return
    const parent = this.canvas.parentElement
    if (!parent || typeof document === 'undefined') return
    const host = document.createElement('div')
    host.className = 'pointer-events-none absolute inset-0 overflow-hidden'
    host.style.zIndex = '5'
    parent.appendChild(host)
    this.calloutHost = host

    // Thin SVG leader line linking the NEXT skill ring to its side-margin card (desktop when room is free).
    const svgNS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(svgNS, 'svg')
    svg.setAttribute('class', 'pointer-events-none absolute inset-0 h-full w-full')
    svg.style.display = 'none'
    const line = document.createElementNS(svgNS, 'line')
    line.setAttribute('stroke-width', '1.5')
    line.setAttribute('stroke-opacity', '0.72')
    line.setAttribute('stroke-dasharray', '4 3')
    const dot = document.createElementNS(svgNS, 'circle')
    dot.setAttribute('r', '3')
    svg.appendChild(line)
    svg.appendChild(dot)
    host.appendChild(svg)
    this.focusSvg = svg
    this.focusLine = line
    this.focusDot = dot

    // Glowing ring at the chosen agent's NEXT skill (stays visible at every zoom; stays clear of key dots & plate).
    const ring = document.createElement('div')
    ring.className = 'pointer-events-none absolute left-0 top-0 rounded-full'
    ring.dataset.academyNextRing = ''
    ring.style.display = 'none'
    ring.style.boxSizing = 'border-box'
    ring.style.willChange = 'transform'
    ring.style.borderWidth = '2.5px'
    ring.style.borderStyle = 'solid'
    host.appendChild(ring)
    this.focusRing = ring

    for (let i = 0; i < 2; i += 1) {
      const root = document.createElement('div')
      root.className = 'kit-card pointer-events-none absolute left-0 top-0 max-w-[220px] !px-2.5 !py-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.55)]'
      root.dataset.kitStyle = this.kitStyle
      root.style.display = 'none'
      root.style.willChange = 'transform'
      root.style.color = 'var(--kit-fg, #eef1f5)'
      root.style.background = CALLOUT_BG[this.kitStyle] || CALLOUT_BG.forged
      root.style.borderLeftWidth = '3px'
      if (this.kitStyle === 'glass') root.style.backdropFilter = 'blur(10px)'

      const row = document.createElement('div')
      row.className = 'flex items-baseline gap-1.5'
      const tag = document.createElement('span')
      tag.className = 'shrink-0 text-[10px] font-extrabold uppercase tracking-[0.12em]'
      const title = document.createElement('div')
      title.className = 'truncate text-[13px] font-bold leading-tight'
      title.style.fontFamily = FONT
      row.appendChild(tag)
      row.appendChild(title)

      const meta = document.createElement('div')
      meta.className = 'mt-0.5 truncate text-[11px] font-semibold leading-tight opacity-80'
      root.appendChild(row)
      root.appendChild(meta)
      host.appendChild(root)
      this.calloutPills.push({ root, tag, title, meta, key: '' })
    }
  }

  /** Projected screen bounding box of all nodes and lane headings (used to place the persistent NEXT card strictly outside the wheel). */
  private wheelScreenBounds(pxPerUnit: number, zoomGrow: number): { minX: number; maxX: number; minY: number; maxY: number } | null {
    const layout = this.layout
    if (!layout || !layout.nodes.length) return null
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const padNode = FACE * 0.65 * zoomGrow * pxPerUnit
    const v = new THREE.Vector3()
    for (const node of layout.nodes) {
      v.set(node.x, node.y, 0).project(this.camera)
      const sx = ((v.x + 1) / 2) * this.size.width
      const sy = ((1 - v.y) / 2) * this.size.height
      if (sx - padNode < minX) minX = sx - padNode
      if (sx + padNode > maxX) maxX = sx + padNode
      if (sy - padNode < minY) minY = sy - padNode
      if (sy + padNode > maxY) maxY = sy + padNode
    }
    const padLaneY = 1.0 * pxPerUnit
    for (const lane of layout.lanes) {
      const padLaneX = Math.max(2.6, laneNameHalfWidth(lane.name)) * pxPerUnit
      v.set(lane.x, lane.y, 0).project(this.camera)
      const sx = ((v.x + 1) / 2) * this.size.width
      const sy = ((1 - v.y) / 2) * this.size.height
      if (sx - padLaneX < minX) minX = sx - padLaneX
      if (sx + padLaneX > maxX) maxX = sx + padLaneX
      if (sy - padLaneY < minY) minY = sy - padLaneY
      if (sy + padLaneY > maxY) maxY = sy + padLaneY
    }
    return { minX, maxX, minY, maxY }
  }

  private fillCalloutPill(
    pill: { root: HTMLDivElement; tag: HTMLSpanElement; title: HTMLDivElement; meta: HTMLDivElement; key: string },
    spec: MapNodeSpec,
    kind: 'hover' | 'selected' | 'tapped' | 'next',
  ): void {
    const nextKey = `${spec.id}|${kind}|${spec.name}|${spec.look}|${spec.stateWord || ''}|${spec.xp}|${spec.color}`
    if (pill.key === nextKey) return
    pill.key = nextKey
    pill.root.dataset.academyMapCallout = spec.id
    pill.root.dataset.calloutKind = kind
    pill.root.style.borderLeftColor = spec.color
    const num = spec.order > 0 ? `#${spec.order}` : ''
    const tagText = kind === 'next' ? (num ? `NEXT · ${num}` : 'NEXT') : num
    pill.tag.textContent = tagText
    pill.tag.style.display = tagText ? '' : 'none'
    pill.tag.style.color = spec.color
    pill.title.textContent = spec.name
    const stateWord = spec.stateWord || STATE_WORD[spec.look]
    const xp = spec.xp ? ` · ${spec.look === 'available' ? '+' : ''}${spec.xp} XP` : ''
    pill.meta.textContent = `${stateWord}${spec.look === 'verified' ? ' ✓' : ''}${xp}`
  }

  /**
   * Position the transient hover/tap callout pill (may float beside the node) and the persistent NEXT skill
   * indicator: always a glowing ring around the skill itself, plus on desktop a non-overlapping side card
   * in the empty margin beside the wheel connected by a thin leader line (ring alone on phones).
   */
  private syncCallouts(pxPerUnit: number, zoomGrow: number): void {
    const layout = this.layout
    if (!layout || this.size.width <= 1 || this.size.height <= 1) return
    this.ensureCalloutLayer()
    if (!this.calloutPills.length) return

    const bounds = {
      left: this.insets.left,
      top: this.insets.top,
      right: Math.max(this.insets.left + 80, this.size.width - this.insets.right),
      bottom: Math.max(this.insets.top + 60, this.size.height - this.insets.bottom),
    }
    const hidePill = (pill: typeof this.calloutPills[number]) => {
      pill.root.style.display = 'none'
      delete pill.root.dataset.academyMapCallout
      delete pill.root.dataset.calloutKind
    }

    // Slot 0: transient hovered / selected / tapped skill (only while its inline plate is hidden).
    const primaryId = this.hovered || this.selected || this.tapped
    const primaryKind = this.hovered ? 'hover' : this.selected ? 'selected' : 'tapped'
    const hoverPill = this.calloutPills[0]
    let placedHover: MapCalloutRect | null = null
    if (primaryId) {
      const index = this.indexOf.get(primaryId)
      const spec = index !== undefined && !this.nameVisible[index] ? this.specOf(primaryId) : undefined
      const pt = spec ? this.screenOf(primaryId) : null
      if (spec && pt && pt.x >= -20 && pt.x <= this.size.width + 20 && pt.y >= -20 && pt.y <= this.size.height + 20) {
        this.fillCalloutPill(hoverPill, spec, primaryKind)
        hoverPill.root.style.display = 'block'
        const width = hoverPill.root.offsetWidth || 150
        const height = hoverPill.root.offsetHeight || 42
        const rest = spec.look === 'locked' ? LOCKED_SCALE : 1
        const faceRadiusPx = (FACE * 0.48) * zoomGrow * rest * pxPerUnit
        const rect = placeMapCallout({ x: pt.x, y: pt.y, faceRadiusPx }, { width, height }, bounds)
        hoverPill.root.style.transform = `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`
        placedHover = rect
      } else {
        hidePill(hoverPill)
      }
    } else {
      hidePill(hoverPill)
    }

    // Slot 1 + glowing ring + leader line: persistent NEXT skill indicator (never covers any skill).
    const nextPill = this.calloutPills[1]
    const focusIndex = this.focusId ? this.indexOf.get(this.focusId) : undefined
    const focusSpec = focusIndex !== undefined && this.focusId ? this.specOf(this.focusId) : undefined
    const focusPt = focusSpec && this.focusId ? this.screenOf(this.focusId) : null
    const focusOnScreen = Boolean(
      focusSpec && focusPt
      && focusPt.x >= -30 && focusPt.x <= this.size.width + 30
      && focusPt.y >= -30 && focusPt.y <= this.size.height + 30,
    )
    const plateVisible = focusIndex !== undefined && Boolean(this.nameVisible[focusIndex])

    if (focusOnScreen && focusSpec && focusPt && this.focusRing) {
      const rest = focusSpec.look === 'locked' ? LOCKED_SCALE : 1
      const unitPx = zoomGrow * rest * pxPerUnit
      const pulse = 0.5 + 0.5 * Math.sin(this.uniforms.uTime.value * 3.4)
      const ringRadius = nextSkillRingRadiusPx(unitPx, plateVisible, pulse)
      const diameter = ringRadius * 2
      this.focusRing.style.display = 'block'
      this.focusRing.dataset.academyNextRing = focusSpec.id
      this.focusRing.style.width = `${diameter}px`
      this.focusRing.style.height = `${diameter}px`
      this.focusRing.style.borderColor = focusSpec.color
      this.focusRing.style.boxShadow = plateVisible
        ? `0 0 ${Math.round(6 + pulse * 4)}px ${focusSpec.color}88, inset 0 0 6px ${focusSpec.color}55`
        : `0 0 ${Math.round(10 + pulse * 8)}px ${focusSpec.color}aa, inset 0 0 6px ${focusSpec.color}55`
      this.focusRing.style.transform = `translate3d(${Math.round(focusPt.x - ringRadius)}px, ${Math.round(focusPt.y - ringRadius)}px, 0)`

      // Side card + leader line only when zoomed out (plate hidden) and desktop side room is free; ring alone on phones & when zoomed in.
      const compact = this.size.width < 640
      const wheelBounds = !plateVisible && !compact && this.focusId !== primaryId ? this.wheelScreenBounds(pxPerUnit, zoomGrow) : null
      if (wheelBounds && nextPill) {
        this.fillCalloutPill(nextPill, focusSpec, 'next')
        nextPill.root.style.display = 'block'
        const width = nextPill.root.offsetWidth || 150
        const height = nextPill.root.offsetHeight || 46
        const sideRect = placeSideCallout(focusPt, wheelBounds, { width, height }, bounds)
        const hitsHover = Boolean(
          sideRect && placedHover
          && sideRect.x < placedHover.x + placedHover.width + 4
          && sideRect.x + sideRect.width + 4 > placedHover.x
          && sideRect.y < placedHover.y + placedHover.height + 4
          && sideRect.y + sideRect.height + 4 > placedHover.y,
        )
        if (sideRect && !hitsHover) {
          nextPill.root.style.transform = `translate3d(${Math.round(sideRect.x)}px, ${Math.round(sideRect.y)}px, 0)`
          if (this.focusSvg && this.focusLine && this.focusDot) {
            const cardEdgeX = sideRect.side === 'right' ? sideRect.x : sideRect.x + sideRect.width
            const cardEdgeY = sideRect.y + sideRect.height / 2
            const dx = cardEdgeX - focusPt.x
            const dy = cardEdgeY - focusPt.y
            const dist = Math.max(1, Math.hypot(dx, dy))
            const startX = focusPt.x + (dx / dist) * (ringRadius + 2)
            const startY = focusPt.y + (dy / dist) * (ringRadius + 2)
            this.focusSvg.style.display = 'block'
            this.focusLine.setAttribute('x1', String(Math.round(startX)))
            this.focusLine.setAttribute('y1', String(Math.round(startY)))
            this.focusLine.setAttribute('x2', String(Math.round(cardEdgeX)))
            this.focusLine.setAttribute('y2', String(Math.round(cardEdgeY)))
            this.focusLine.setAttribute('stroke', focusSpec.color)
            this.focusDot.setAttribute('cx', String(Math.round(startX)))
            this.focusDot.setAttribute('cy', String(Math.round(startY)))
            this.focusDot.setAttribute('fill', focusSpec.color)
          }
        } else {
          hidePill(nextPill)
          if (this.focusSvg) this.focusSvg.style.display = 'none'
        }
      } else {
        if (nextPill) hidePill(nextPill)
        if (this.focusSvg) this.focusSvg.style.display = 'none'
      }
    } else {
      if (this.focusRing) this.focusRing.style.display = 'none'
      if (this.focusSvg) this.focusSvg.style.display = 'none'
      if (nextPill) hidePill(nextPill)
    }
  }

  // ── pointer ──

  private wake(ms = 900): void {
    this.busyUntil = Math.max(this.busyUntil, performance.now() + ms)
  }

  /** The skill under a point: far out a skill is drawn bigger, and its whole face answers (the nearest wins). */
  private nodeAt(at: { x: number; y: number }): string | null {
    return this.layout ? pickMapNode(this.layout.nodes, at.x, at.y, Math.max(ACADEMY_MAP.hitRadius, 0.8 * this.uniforms.uZoom.value)) : null
  }

  /** The board point under a canvas point. */
  private boardAt(clientX: number, clientY: number): { x: number; y: number; nx: number; ny: number } {
    const bounds = this.canvas.getBoundingClientRect()
    const nx = ((clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1
    const ny = 1 - ((clientY - bounds.top) / Math.max(1, bounds.height)) * 2
    const far = new THREE.Vector3(nx, ny, 0.5).unproject(this.camera)
    const origin = this.camera.position
    const dz = far.z - origin.z
    const t = Math.abs(dz) > 1e-6 ? -origin.z / dz : 0
    return { x: origin.x + (far.x - origin.x) * t, y: origin.y + (far.y - origin.y) * t, nx, ny }
  }

  private setHover(id: string | null): void {
    if (id === this.hovered) return
    this.hovered = id
    this.canvas.style.cursor = id ? 'pointer' : this.drag ? 'grabbing' : 'grab'
    this.applyScaleGoals()
    this.applyLines()
    this.handlers.onHover(id)
  }

  /** The two fingers' midpoint and gap, as shares of the canvas's height from its middle. */
  private pinchNow(): AcademyMapPinch | null {
    if (this.pointers.size !== 2) return null
    const [a, b] = [...this.pointers.values()]
    const bounds = this.canvas.getBoundingClientRect()
    const height = Math.max(1, bounds.height)
    return {
      x: ((a.x + b.x) / 2 - bounds.left - bounds.width / 2) / height,
      y: -((a.y + b.y) / 2 - bounds.top - bounds.height / 2) / height,
      gap: Math.hypot(a.x - b.x, a.y - b.y) / height,
    }
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || (this.drag && event.pointerType !== 'touch') || this.pointers.size >= 2) return
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.pointers.size === 2) {
      // The second finger: from here on the two pinch and move the board together, and neither picks a skill.
      try { this.canvas.setPointerCapture(event.pointerId) } catch { /* a synthetic pointer */ }
      this.drag = null
      this.velocity = { x: 0, y: 0 }
      this.goal = { ...this.view }
      this.pinch = this.pinchNow()
      this.setHover(null)
      this.wake()
      return
    }
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, at: performance.now() }
    this.velocity = { x: 0, y: 0 }
    try { this.canvas.setPointerCapture(event.pointerId) } catch { /* a synthetic pointer */ }
    this.wake()
  }

  private onPointerMove = (event: PointerEvent): void => {
    const held = this.pointers.get(event.pointerId)
    if (held) {
      held.x = event.clientX
      held.y = event.clientY
    }
    if (this.pinch) {
      const to = this.pinchNow()
      if (held && to && this.layout) {
        this.goal = pinchMapView(this.goal, this.pinch, to, this.layout.radius, this.maxSpan())
        this.view = { ...this.goal }
        this.pinch = to
        this.took(true)
        this.wake()
      }
      return
    }
    const at = this.boardAt(event.clientX, event.clientY)
    this.parallax.goalX = at.nx
    this.parallax.goalY = at.ny
    const drag = this.drag
    if (drag && drag.id === event.pointerId) {
      const dx = event.clientX - drag.x
      const dy = event.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 5) return
      // Grab the board: it follows the pointer one to one, whatever you grabbed it by.
      const perPixel = this.view.span / this.size.height
      const now = performance.now()
      const dt = Math.max(1, now - drag.at)
      const moveX = -dx * perPixel
      const moveY = dy * perPixel
      this.velocity = { x: (moveX / dt) * 16, y: (moveY / dt) * 16 }
      const next = clampMapView({ ...this.goal, x: this.goal.x + moveX, y: this.goal.y + moveY }, this.layout?.radius || 1, this.maxSpan())
      this.goal = next
      this.took(false)
      this.view = { ...this.view, x: next.x, y: next.y }
      this.drag = { ...drag, x: event.clientX, y: event.clientY, moved: true, at: now }
      this.canvas.style.cursor = 'grabbing'
      this.wake()
      return
    }
    this.setHover(this.nodeAt(at))
    this.wake(400)
  }

  private onPointerUp = (event: PointerEvent): void => {
    // A third finger or a palm that comes and goes is none of the two that pinch: it ends nothing.
    const held = this.pointers.delete(event.pointerId)
    if (this.pinch && !held) return
    if (this.pinch) {
      // One finger lifted: the other goes on dragging, and lifting it picks nothing.
      this.pinch = null
      try { this.canvas.releasePointerCapture(event.pointerId) } catch { /* not captured */ }
      const [rest] = [...this.pointers]
      if (rest) this.drag = { id: rest[0], x: rest[1].x, y: rest[1].y, moved: true, at: performance.now() }
      this.wake()
      return
    }
    const drag = this.drag
    if (!drag || drag.id !== event.pointerId) return
    this.drag = null
    try { this.canvas.releasePointerCapture(event.pointerId) } catch { /* not captured */ }
    if (!drag.moved && event.type === 'pointerup') {
      const at = this.boardAt(event.clientX, event.clientY)
      const id = this.nodeAt(at)
      this.tapped = id
      if (id) this.handlers.onPick(id)
    } else if (performance.now() - drag.at > 80) {
      this.velocity = { x: 0, y: 0 } // held still before letting go: no throw
    }
    this.canvas.style.cursor = this.hovered ? 'pointer' : 'grab'
    this.wake(1400)
  }

  private onPointerLeave = (): void => {
    this.parallax.goalX = 0
    this.parallax.goalY = 0
    if (!this.drag) this.setHover(null)
    this.wake()
  }

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    if (!this.layout) return
    const bounds = this.canvas.getBoundingClientRect()
    const px = (event.clientX - bounds.left - bounds.width / 2) / Math.max(1, bounds.height)
    const py = -(event.clientY - bounds.top - bounds.height / 2) / Math.max(1, bounds.height)
    const delta = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY
    this.goal = zoomMapView(this.goal, Math.max(-600, Math.min(600, delta)), px, py, this.layout.radius, this.maxSpan())
    this.took(true)
    this.wake()
  }

  private onDoubleClick = (event: MouseEvent): void => {
    const at = this.boardAt(event.clientX, event.clientY)
    if (this.layout && !this.nodeAt(at)) this.fit()
  }

  // ── the frame ──

  private tick = (now: number): void => {
    if (this.disposed || !this.active) return
    this.raf = requestAnimationFrame(this.tick)
    this.frame += 1
    // At rest only the slow pulses move: every second frame is plenty for them.
    const busy = now < this.busyUntil || this.flashes.size > 0 || this.drag !== null || this.pinch !== null
    if (!busy && this.frame % 2 === 1) return
    if (!this.layout || !this.tiles || !this.glows) return
    const started = performance.now()
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastFrame) / 1000))
    this.lastFrame = now
    const ease = 1 - Math.exp(-dt * 11)

    // A thrown board glides on.
    if (!this.drag && (Math.abs(this.velocity.x) > 0.0005 || Math.abs(this.velocity.y) > 0.0005)) {
      this.goal = clampMapView({ ...this.goal, x: this.goal.x + this.velocity.x * dt * 60, y: this.goal.y + this.velocity.y * dt * 60 }, this.layout.radius, this.maxSpan())
      const drag = Math.exp(-dt * 5.5)
      this.velocity.x *= drag
      this.velocity.y *= drag
      this.wake(200)
    }
    this.view.x += (this.goal.x - this.view.x) * ease
    this.view.y += (this.goal.y - this.view.y) * ease
    this.view.span += (this.goal.span - this.view.span) * ease
    this.parallax.x += (this.parallax.goalX - this.parallax.x) * (1 - Math.exp(-dt * 5))
    this.parallax.y += (this.parallax.goalY - this.parallax.y) * (1 - Math.exp(-dt * 5))

    // The camera looks at the view's centre from slightly off to the pointer's side: a small tilt.
    const distance = this.view.span / (2 * Math.tan((FOV * Math.PI) / 360))
    this.camera.position.set(this.view.x - this.parallax.x * distance * 0.075, this.view.y - this.parallax.y * distance * 0.06, distance)
    this.camera.lookAt(this.view.x, this.view.y, 0)
    this.camera.updateMatrixWorld()

    // Nodes rising under the pointer.
    const scale = this.tiles.geometry.getAttribute('aScale') as THREE.InstancedBufferAttribute
    let scaled = false
    for (let index = 0; index < this.scales.length; index += 1) {
      const goal = this.scaleGoals[index]
      const value = this.scales[index]
      if (Math.abs(goal - value) < 0.0015) continue
      this.scales[index] = value + (goal - value) * (1 - Math.exp(-dt * 16))
      scale.setX(index, this.scales[index])
      scaled = true
    }
    if (scaled) {
      scale.needsUpdate = true
      this.wake(120)
    }

    // A node that just lit up.
    if (this.flashes.size) {
      const glow = this.glows.geometry.getAttribute('aGlow') as THREE.InstancedBufferAttribute
      const wall = performance.now()
      for (const [index, startedAt] of this.flashes) {
        const t = (wall - startedAt) / FLASH_MS
        if (t >= 1) {
          this.flashes.delete(index)
          glow.setW(index, 0)
        } else glow.setW(index, 2.6 * (1 - t) * (1 - t))
      }
      glow.needsUpdate = true
    }
    // Far out, nodes hold their size on screen; inline name plates only appear once letters reach >= 11 px.
    const pxPerUnit = this.size.height / Math.max(0.001, this.view.span)
    this.uniforms.uZoom.value = Math.min(this.layout?.grow ?? 1, Math.max(1, Math.max(MIN_NODE_PX, Math.min(30, this.size.height * 0.038)) / pxPerUnit))
    // A line keeps its width on screen too: thinner than a pixel it falls apart into dots, and the tree loses its branches.
    this.uniforms.uLineMin.value = MIN_LINE_PX / this.renderer.getPixelRatio() / pxPerUnit
    this.applyNames(this.uniforms.uZoom.value, pxPerUnit)
    this.syncCallouts(pxPerUnit, this.uniforms.uZoom.value)
    this.uniforms.uTime.value = (now - this.startedAt) / 1000
    this.uniforms.uFade.value = Math.min(1, (now - this.startedAt) / 320)
    this.renderer.render(this.scene, this.camera)
    this.stats.frames += 1
    this.stats.ms += performance.now() - started
  }
}
