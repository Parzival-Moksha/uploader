// ░▒▓ ULTRAHAND, THE LOOKS — the beam, the Q and E medallions and the hint plates, one look per menu style ▓▒░
// (Battlemage, 24 Dec 2026.) Same workbench and surfaces as the gizmo (lib/forge/gizmo-skin), so what he builds with is
// one set of tools. Every shape, material and picture is made once per style and kept: a grab adds nothing to the
// graphics memory, so nothing here is ever disposed.

import * as THREE from 'three'
import type { MenuStyleId } from '../ui-kit/menu-look'
import { at, Forge, HALF_PI, turned, type Tint } from './gizmo-skin/forge-kit'
import { BRASS, BRONZE, CLEAR, DARK_WOOD, GOLD, ICE, IRON, RUNE_BLUE, SAPPHIRE, shell, STONE, WOAD, WOOD } from './gizmo-skin/looks'
import { drawnInFront, gizmoMaterial } from './gizmo-skin/materials'

const once = <T,>(make: (style: MenuStyleId) => T) => {
  const kept = new Map<MenuStyleId, T>()
  return (style: MenuStyleId): T => { let own = kept.get(style); if (!own) kept.set(style, own = make(style)); return own }
}

// ── the beam ────────────────────────────────────────────────────────────────────────────────────────

/** Forged: molten gold with sparks. Terminal: phosphor green beam with amber thread. Parchment: gold ink with a woad thread. Glass: clear light that splits. */
const BEAMS: Record<MenuStyleId, { core: Tint; edge: Tint; threads: [Tint, Tint]; pattern: number }> = {
  forged: { core: [4.2, 2.5, 0.9], edge: [2.6, 0.6, 0.06], threads: [[3.6, 1.5, 0.25], [3.6, 1.5, 0.25]], pattern: 0 },
  terminal: { core: [0.9, 4.4, 1.7], edge: [0.06, 1.9, 0.48], threads: [[0.35, 3.6, 1.2], [3.6, 2.4, 0.25]], pattern: 1 },
  parchment: { core: [3.4, 2.5, 1.2], edge: [1.5, 0.75, 0.16], threads: [[2.6, 1.6, 0.4], [0.12, 0.5, 1.9]], pattern: 2 },
  glass: { core: [3.2, 3.6, 4], edge: [0.5, 1.7, 2.9], threads: [[3, 0.8, 2.2], [0.5, 2.8, 2.2]], pattern: 3 },
}

const ACROSS = 10
const ALONG = 56

/** The core, two threads wound round it and a flare at each end, as one shape. The shader bends it. */
function beamGeometry(): THREE.BufferGeometry {
  // x: along (0 hand, 1 thing). y: round the tube, or the flare's corner. z: 0 core, 1 and 2 threads, 3 hand flare, 4 thing flare.
  const spot: number[] = []
  const index: number[] = []
  for (const kind of [0, 1, 2]) {
    const first = spot.length / 3
    for (let s = 0; s <= ALONG; s++) for (let k = 0; k <= ACROSS; k++) spot.push(s / ALONG, (k / ACROSS) * Math.PI * 2, kind)
    for (let s = 0; s < ALONG; s++) for (let k = 0; k < ACROSS; k++) {
      const a = first + s * (ACROSS + 1) + k
      index.push(a, a + 1, a + ACROSS + 1, a + 1, a + ACROSS + 2, a + ACROSS + 1)
    }
  }
  for (const kind of [3, 4]) {
    const first = spot.length / 3
    for (let corner = 0; corner < 4; corner++) spot.push(kind - 3, corner, kind)
    index.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(spot, 3))
  g.setIndex(index)
  return g
}

let beamShape: THREE.BufferGeometry | null = null
export const beamShapeOnce = () => (beamShape ??= beamGeometry())

export const beamMaterial = once(style => {
  const look = BEAMS[style]
  const rgb = (t: Tint) => new THREE.Vector3(t[0], t[1], t[2])
  return new THREE.ShaderMaterial({
    uniforms: {
      uHand: { value: new THREE.Vector3() }, uBend: { value: new THREE.Vector3() }, uThing: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uGrow: { value: 0 }, uWidth: { value: 0.05 }, uLength: { value: 1 }, uTurn: { value: 0 },
      uCore: { value: rgb(look.core) }, uEdge: { value: rgb(look.edge) }, uThreadA: { value: rgb(look.threads[0]) }, uThreadB: { value: rgb(look.threads[1]) },
      uPattern: { value: look.pattern },
    },
    vertexShader: /* glsl */`
      uniform vec3 uHand, uBend, uThing;
      uniform float uTime, uGrow, uWidth, uLength, uTurn;
      varying vec3 vNormalView, vToEye;
      varying vec2 vCorner;
      varying float vAlong, vKind;
      vec3 curve(float t) { float s = 1.0 - t; return s * s * uHand + 2.0 * s * t * uBend + t * t * uThing; }
      void main() {
        float kind = position.z;
        float along = position.x * uGrow;
        vAlong = along; vKind = kind; vCorner = vec2(0.0); vNormalView = vec3(0.0, 0.0, 1.0); vToEye = vec3(0.0, 0.0, 1.0);
        if (kind > 2.5) {
          vec2 corner = vec2(position.y == 0.0 || position.y == 3.0 ? -1.0 : 1.0, position.y < 1.5 ? -1.0 : 1.0);
          vCorner = corner;
          vec4 eye = viewMatrix * vec4(curve(along), 1.0);
          // Towards the eye a little, so the flare is not cut in half by what it sits on.
          eye.xyz *= 1.0 - min(0.25, uWidth * 5.0) / max(0.5, length(eye.xyz));
          // Never a sun in his face: with the eye right at the hand (first person) it stays a small light.
          eye.xy += corner * min(uWidth * (kind > 3.5 ? 8.5 : 5.0), length(eye.xyz) * 0.07);
          gl_Position = projectionMatrix * eye;
          return;
        }
        vec3 middle = curve(along);
        vec3 ahead = normalize(curve(min(1.0, along + 0.01)) - curve(max(0.0, along - 0.01)) + vec3(1e-6, 0.0, 0.0));
        vec3 side = normalize(cross(ahead, abs(ahead.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
        vec3 above = cross(side, ahead);
        float ends = smoothstep(0.0, 0.12, along) * smoothstep(0.0, 0.06, uGrow - along);
        float radius = uWidth * (0.55 + 0.45 * ends) * (1.0 + 0.16 * sin(along * uLength * 5.0 - uTime * 9.0));
        if (kind > 0.5) {
          float wind = along * uLength * 3.2 - uTime * 5.0 + (kind - 1.0) * 3.14159265 + uTurn;
          middle += (side * cos(wind) + above * sin(wind)) * uWidth * 2.3 * ends;
          radius = uWidth * 0.3 * (0.4 + 0.6 * ends);
        }
        vec3 out_ = side * cos(position.y) + above * sin(position.y);
        vec4 eye = viewMatrix * vec4(middle + out_ * radius, 1.0);
        vNormalView = (viewMatrix * vec4(out_, 0.0)).xyz;
        vToEye = -eye.xyz;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCore, uEdge, uThreadA, uThreadB;
      uniform float uTime, uLength, uPattern;
      varying vec3 vNormalView, vToEye;
      varying vec2 vCorner;
      varying float vAlong, vKind;
      float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
      void main() {
        vec3 colour; float alpha;
        float metres = vAlong * uLength;
        if (vKind > 2.5) {
          float far = length(vCorner);
          if (far > 1.0) discard;
          float angle = atan(vCorner.y, vCorner.x);
          float rays = 0.72 + 0.28 * sin(angle * (uPattern == 3.0 ? 6.0 : 8.0) + uTime * 2.0);
          float glow = pow(1.0 - far, 3.0) * 1.3 + (1.0 - smoothstep(0.0, 0.09, abs(far - 0.55))) * 0.32 * rays;
          colour = mix(uEdge, uCore, clamp(1.4 - far * 2.6, 0.0, 1.0));
          alpha = clamp(glow, 0.0, 1.0);
        } else {
          float facing = clamp(abs(dot(normalize(vNormalView), normalize(vToEye))), 0.0, 1.0);
          float flow;
          if (uPattern == 0.0) flow = 0.62 + 0.38 * noise(metres * 9.0 - uTime * 16.0) + 0.9 * step(0.93, noise(metres * 21.0 - uTime * 26.0));
          else if (uPattern == 1.0) flow = 0.45 + 0.75 * smoothstep(0.32, 0.4, fract(metres * 1.7 - uTime * 1.9)) * smoothstep(1.0, 0.92, fract(metres * 1.7 - uTime * 1.9));
          else if (uPattern == 2.0) flow = 0.72 + 0.34 * sin(metres * 5.0 - uTime * 7.0) * noise(metres * 3.0 - uTime * 4.0);
          else flow = 0.82 + 0.4 * pow(0.5 + 0.5 * sin(metres * 3.0 - uTime * 10.0), 8.0);
          if (vKind < 0.5) {
            colour = mix(uEdge, uCore, facing * facing * facing) * flow;
            alpha = pow(facing, 1.4) * 0.95;
          } else {
            colour = (vKind < 1.5 ? uThreadA : uThreadB) * (0.6 + 0.4 * flow);
            alpha = pow(facing, 0.8) * 0.9;
          }
        }
        // Half light, half paint: it glows in the dark and still shows against a bright sky.
        gl_FragColor = vec4(colour * alpha, alpha * 0.75);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  })
})

// ── the medallions ──────────────────────────────────────────────────────────────────────────────────

const INK = [0.03, 0.034, 0.045] as const
const face = at(0, 0, 0, [HALF_PI, 0, 0])
/** A disc of radius 1 towards the reader, its rim raised, its plate at 0.06. */
const disc = (sides: number, turnBy = 0) => turned([[0, -0.13], [0.9, -0.13], [1, -0.05], [1, 0.07], [0.94, 0.13], [0.84, 0.13], [0.78, 0.05], [0, 0.05]], sides, turnBy)
const plate = (sides: number, turnBy = 0) => turned([[0, 0.02], [0.79, 0.02], [0.79, 0.06], [0, 0.06]], sides, turnBy)
const hoop = (radius: number, thick: number, z: number, sides = 48, round = 8) => ({ shape: new THREE.TorusGeometry(radius, thick, round, sides), move: at(0, 0, z) })

const MEDALS: Record<MenuStyleId, { build: (forge: Forge) => void; arrow: Tint }> = {
  forged: {
    arrow: GOLD,
    build(forge) {
      forge.add(disc(40), IRON, { move: face }).add(plate(40), INK, { move: face, polished: true })
      for (const [r, t] of [[0.98, 0.05], [0.8, 0.028]]) { const h = hoop(r, t, 0.11); forge.add(h.shape, GOLD, { flat: false, polished: true, move: h.move }) }
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; forge.add(new THREE.OctahedronGeometry(0.05, 1), i % 2 ? SAPPHIRE : GOLD, { polished: true, move: at(Math.cos(a) * 0.89, Math.sin(a) * 0.89, 0.13) }) }
    },
  },
  terminal: {
    arrow: RUNE_BLUE,
    build(forge) {
      forge.add(disc(8, Math.PI / 8), STONE, { move: face }).add(plate(8, Math.PI / 8), [0.02, 0.05, 0.03], { move: face, polished: true })
      const h = hoop(0.82, 0.035, 0.11, 8, 4)
      forge.add(h.shape, BRONZE, { polished: true, move: at(0, 0, 0.11, [0, 0, Math.PI / 8]) })
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; forge.add(new THREE.BoxGeometry(0.035, 0.16, 0.03), RUNE_BLUE, { polished: true, move: at(Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.12, [0, 0, a + (i % 2 ? 0.7 : -0.7)]) }) }
    },
  },
  parchment: {
    arrow: BRASS,
    build(forge) {
      forge.add(disc(40), WOOD, { move: face }).add(plate(40), [1.5, 1.12, 0.62], { move: face, polished: true })
      for (const [r, t] of [[0.8, 0.03], [0.99, 0.025]]) { const h = hoop(r, t, 0.1); forge.add(h.shape, BRASS, { flat: false, polished: true, move: h.move }) }
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; forge.add(new THREE.BoxGeometry(0.17, 0.13, 0.05), DARK_WOOD, { move: at(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.115, [0, 0, a]) }).add(new THREE.SphereGeometry(0.045, 8, 6), WOAD, { flat: false, polished: true, move: at(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.15) }) }
    },
  },
  glass: {
    arrow: ICE,
    build(forge) {
      forge.add(plate(40), [0.03, 0.09, 0.16, 0.72], { move: face, polished: true }).add(disc(40), shell(ICE, 0.42), { move: face, flat: false, polished: true })
      const h = hoop(0.97, 0.028, 0.08)
      forge.add(h.shape, CLEAR, { flat: false, polished: true, move: h.move })
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; forge.add(new THREE.OctahedronGeometry(0.06, 0), ICE, { polished: true, move: at(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.12, [0, 0, a], [1.5, 0.8, 0.8]) }) }
    },
  },
}

/**
 * An arrow bent round the medallion, lying nearly flat: the near side of the thing goes the way it points. Q (-1)
 * runs past the front to the left, E (1) to the right.
 */
export function turnArrow(way: -1 | 1, tint: Tint): THREE.BufferGeometry {
  const RADIUS = 1.42
  const spot = (angle: number) => new THREE.Vector3(way * Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS)
  // It ends in front, where the head is seen from the side; behind the medallion it would point into the picture.
  const [from, to] = [Math.PI * 1.1, Math.PI * 0.3]
  const arc = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => spot(from + ((to - from) * i) / 24)))
  const forge = new Forge()
  const tail = new THREE.TubeGeometry(arc, 40, 0.12, 8)
  // Thin at the tail, full at the head.
  const p = tail.getAttribute('position')
  const middle = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 9) / 40
    arc.getPoint(t, middle)
    const thick = 0.3 + 0.7 * Math.min(1, t * 1.8)
    p.setXYZ(i, middle.x + (p.getX(i) - middle.x) * thick, middle.y + (p.getY(i) - middle.y) * thick, middle.z + (p.getZ(i) - middle.z) * thick)
  }
  forge.add(tail, tint, { flat: false, polished: true })
  const end = arc.getPoint(1)
  const ahead = end.clone().sub(arc.getPoint(0.97)).normalize()
  const move = new THREE.Matrix4().compose(end.clone().addScaledVector(ahead, 0.24), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ahead), new THREE.Vector3(1, 1, 1))
  forge.add(new THREE.ConeGeometry(0.33, 0.62, 14), tint, { polished: true, move })
  return forge.done()
}

export interface Medal { medal: THREE.BufferGeometry; arrow: THREE.BufferGeometry; metal: THREE.MeshMatcapMaterial; arrowMetal: THREE.MeshMatcapMaterial; letter: THREE.Material }

/** The two medallions of a style; each has its own materials, so the one being pressed lights up alone. */
export const medals = once<{ Q: Medal; E: Medal }>(style => {
  const forge = new Forge()
  MEDALS[style].build(forge)
  const medal = forge.done()
  const one = (letter: 'Q' | 'E', way: -1 | 1): Medal => ({
    medal, arrow: turnArrow(way, MEDALS[style].arrow), metal: gizmoMaterial(style), arrowMetal: gizmoMaterial(style),
    letter: painted(256, 256, FONTS[style], pen => {
      pen.font = `700 176px ${FONTS[style]}`
      pen.textAlign = 'center'
      pen.textBaseline = 'alphabetic'
      const box = pen.measureText(letter)
      const y = 128 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2
      pen.shadowColor = WORDS[style].glow
      pen.shadowBlur = 16
      pen.fillStyle = WORDS[style].letter
      pen.fillText(letter, 128, y)
      pen.shadowBlur = 0
      pen.fillText(letter, 128, y)
    }).material,
  })
  return { Q: one('Q', -1), E: one('E', 1) }
})

// ── written things ──────────────────────────────────────────────────────────────────────────────────

const FONTS: Record<MenuStyleId, string> = { forged: 'Cinzel, Georgia, serif', terminal: '"JetBrains Mono", Consolas, monospace', parchment: 'Cinzel, Georgia, serif', glass: '"Space Grotesk", system-ui, sans-serif' }
const WORDS: Record<MenuStyleId, { letter: string; glow: string; text: string; back: [string, string]; line: string; inner: string; key: string; keyText: string; round: number }> = {
  forged: { letter: '#ffe3a0', glow: 'rgba(255,150,40,0.8)', text: '#f3dca6', back: ['#2b2a2e', '#0e0d10'], line: '#c08a35', inner: 'rgba(255,220,150,0.22)', key: '#46361a', keyText: '#ffe7b0', round: 10 },
  terminal: { letter: '#4ade80', glow: 'rgba(74,222,128,0.9)', text: '#b8f8c8', back: ['#07140c', '#030805'], line: '#22c55e', inner: 'rgba(34,197,94,0.32)', key: '#1a1405', keyText: '#fde68a', round: 0 },
  parchment: { letter: '#3b2108', glow: 'rgba(255,244,214,0.9)', text: '#3a230b', back: ['#ecd9ae', '#d3b57b'], line: '#6e4418', inner: 'rgba(120,70,20,0.4)', key: '#6e4418', keyText: '#fbe9c2', round: 10 },
  glass: { letter: '#f2fbff', glow: 'rgba(120,215,255,0.95)', text: '#eef8ff', back: ['rgba(26,40,58,0.78)', 'rgba(12,20,32,0.82)'], line: 'rgba(200,235,255,0.75)', inner: 'rgba(255,255,255,0.14)', key: 'rgba(150,215,255,0.3)', keyText: '#ffffff', round: 26 },
}

/** A picture drawn on a canvas; drawn again once the style's own font is in. */
function painted(width: number, height: number, font: string, draw: (pen: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const paint = () => {
    const pen = canvas.getContext('2d')
    if (!pen) return
    pen.clearRect(0, 0, width, height)
    draw(pen)
    texture.needsUpdate = true
  }
  paint()
  void document.fonts?.load(`700 64px ${font.split(',')[0]}`).then(faces => { if (faces.length) paint() }, () => {})
  // Alpha test off, edges smooth; in front like the medallion it lies on, and a hair nearer than its plate.
  const material = drawnInFront(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }))
  material.customProgramCacheKey = () => 'oasis-ultrahand-words'
  return { material, texture }
}

/** Words in a hint; those between square brackets are keys. */
export type HintText = string
const HEIGHT = 128

function hintPlate(style: MenuStyleId, text: HintText): { material: THREE.Material; aspect: number } {
  const look = WORDS[style]
  const parts = text.split(/(\[[^\]]+\])/).map(p => p.trim()).filter(Boolean).map(p => p.startsWith('[') ? { key: true, words: p.slice(1, -1) } : { key: false, words: p })
  const font = (key: boolean) => `700 ${key ? 46 : 48}px ${FONTS[style]}`
  const GAP = 18, PAD = 44, KEY_PAD = 20
  // The plate's length is set with the font that is there now; the real one may be a little wider, so some room is left.
  const measure = document.createElement('canvas').getContext('2d')
  const widthOf = (pen: CanvasRenderingContext2D | null, p: { key: boolean; words: string }) => { if (pen) pen.font = font(p.key); return (pen?.measureText(p.words).width ?? 300) + (p.key ? KEY_PAD * 2 : 0) }
  const total = (pen: CanvasRenderingContext2D | null) => parts.reduce((sum, p) => sum + widthOf(pen, p), 0) + GAP * (parts.length - 1)
  const width = Math.min(2048, Math.ceil(total(measure) * 1.12 + PAD * 2))
  const { material } = painted(width, HEIGHT, FONTS[style], pen => {
    const fill = pen.createLinearGradient(0, 0, 0, HEIGHT)
    fill.addColorStop(0, look.back[0])
    fill.addColorStop(1, look.back[1])
    const box = (inset: number, round: number) => { pen.beginPath(); pen.roundRect(inset, inset, width - inset * 2, HEIGHT - inset * 2, round) }
    box(8, look.round); pen.fillStyle = fill; pen.fill()
    pen.lineWidth = 5; pen.strokeStyle = look.line; pen.stroke()
    box(17, look.round * 0.7); pen.lineWidth = 2; pen.strokeStyle = look.inner; pen.stroke()
    pen.textBaseline = 'middle'
    pen.textAlign = 'left'
    let x = (width - total(pen)) / 2
    for (const p of parts) {
      const w = widthOf(pen, p)
      if (p.key) { pen.beginPath(); pen.roundRect(x, 30, w, HEIGHT - 60, 10); pen.fillStyle = look.key; pen.fill(); pen.lineWidth = 2.5; pen.strokeStyle = look.line; pen.stroke() }
      pen.fillStyle = p.key ? look.keyText : look.text
      pen.fillText(p.words, x + (p.key ? KEY_PAD : 0), HEIGHT / 2 + 3)
      x += w + GAP
    }
  })
  return { material, aspect: width / HEIGHT }
}

const plates = new Map<string, { material: THREE.Material; aspect: number }>()
/** One picture per style and text, kept. */
export function hint(style: MenuStyleId, text: HintText): { material: THREE.Material; aspect: number } {
  const key = `${style}|${text}`
  let own = plates.get(key)
  if (!own) plates.set(key, own = hintPlate(style, text))
  return own
}

let square: THREE.PlaneGeometry | null = null
/** One square metre, for everything written. */
export const sheet = () => (square ??= new THREE.PlaneGeometry(1, 1))
