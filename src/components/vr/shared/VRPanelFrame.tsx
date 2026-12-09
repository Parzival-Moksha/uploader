'use client'

// ░▒▓ THE FORGED PANEL IN 3D — the desktop kit's frame, page and plates as meshes, for the headset (Hipster, 6 Dec) ▓▒░
// The owner (6 Dec): "the same experience in desktop as on VR". VR visionary builds the shared 3D agent window (his
// VRSharedAgentWindow.tsx, @react-three/uikit inside); this file gives it the desktop's forged look from the SAME
// pictures and numbers as the page kit (src/components/ui-kit/kit-css.ts, forged): the 9-slice iron frame
// (/ui/rail/frame-9.png, slices 165 125 115 125, drawn borders 40 30 28 30 CSS px), the page picture
// (/ui/spellbook/frame/page-bg-agent.jpg) under the dark wash, inset 6 / 15 px as on the desktop, and the rail plates
// for buttons, labelled in Cinzel (troika reads our woff2). Plain R3F meshes, not uikit nodes: they sit behind and
// around any content, uikit or not. Sizes in metres; pxPerMetre turns the desktop's CSS pixels into metres
// (500: a 900 px desktop panel is 1.8 m wide).
//
// Draw order on one plane: the page (opaque, writes depth) at z 0, the wash just above, the content at Z_CONTENT,
// the frame on top at Z_FRAME (it overlaps the page's edges as on the desktop). Pressing is VR visionary's: VRPlate
// takes handlers and puts its id in userData.vrId for his ray.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { Text } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export const FORGED_3D = {
  frame: { url: '/ui/rail/frame-9.png', size: [310, 340] as const, slice: [165, 125, 115, 125] as const, border: [40, 30, 28, 30] as const },
  page: '/ui/spellbook/frame/page-bg-agent.jpg',
  /** The page sits 6 px in from the left, 15 px down, 12.5 px narrower and 22 px shorter than the frame (kit-css). */
  pageInset: { left: 6, top: 15, w: 12.5, h: 22 },
  plates: {
    silver: '/ui/rail/plate-silver.png',
    gold: '/ui/rail/plate-gold.png',
    red: '/ui/rail/plate-red.png',
    blue: '/ui/rail/plate-blue.png',
    green: '/ui/rail/plate-green.png',
    violet: '/ui/rail/plate-violet.png',
    ember: '/ui/rail/plate-ember.png',
  },
  fonts: { title: '/fonts/ui/cinzel-latin.woff2', body: '/fonts/ui/cormorant-garamond-latin.woff2' },
  gold: '#f1dca8',
  goldDeep: '#e3c27a',
  body: '#efe6d2',
  ink: '#08090d',
} as const

export type VRPlateKind = keyof typeof FORGED_3D.plates

export const Z_WASH = 0.0005
export const Z_CONTENT = 0.002
export const Z_FRAME = 0.004

// ── Textures: one shared, cached texture per picture (never disposed: every panel uses the same few) ──

const textures = new Map<string, THREE.Texture>()
const waiting = new Map<string, Set<() => void>>()

function loadTexture(url: string): THREE.Texture | null {
  const have = textures.get(url)
  if (have) return have.image ? have : null
  if (typeof window === 'undefined') return null
  const tex = new THREE.TextureLoader().load(BASE + url, () => {
    for (const call of waiting.get(url) ?? []) call()
    waiting.delete(url)
  })
  tex.colorSpace = THREE.SRGBColorSpace
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.anisotropy = 4
  textures.set(url, tex)
  return null
}

/** The picture at url as a texture once loaded (null before); every caller shares one texture. */
export function useForgedTexture(url: string): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(() => loadTexture(url))
  useEffect(() => {
    const now = loadTexture(url)
    if (now) { setTex(now); return }
    const call = () => setTex(textures.get(url) ?? null)
    const set = waiting.get(url) ?? new Set()
    set.add(call)
    waiting.set(url, set)
    return () => { waiting.get(url)?.delete(call) }
  }, [url])
  return tex
}

// ── The 9-slice frame as geometry ──

type Edges = readonly [top: number, right: number, bottom: number, left: number]

/**
 * A w x h plane centred on 0,0 cut into 9 quads: corners keep their size (border, metres), edges stretch, as CSS
 * border-image does. slice: the picture's cut in pixels; size: the picture in pixels. fill: draw the middle too.
 * Pure: tested without a renderer.
 */
export function nineSliceGeometry(w: number, h: number, border: Edges, slice: Edges, size: readonly [number, number], fill = false): THREE.BufferGeometry {
  const [bt, br, bb, bl] = border
  const [st, sr, sb, sl] = slice
  const [iw, ih] = size
  const xs = [-w / 2, -w / 2 + bl, w / 2 - br, w / 2]
  const ys = [h / 2, h / 2 - bt, -h / 2 + bb, -h / 2]
  const us = [0, sl / iw, 1 - sr / iw, 1]
  const vs = [1, 1 - st / ih, sb / ih, 0]
  const positions: number[] = []
  const uvs: number[] = []
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { positions.push(xs[c], ys[r], 0); uvs.push(us[c], vs[r]) }
  const index: number[] = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === 1 && c === 1 && !fill) continue
      const a = r * 4 + c, b = a + 1, d = a + 4, e = d + 1
      index.push(a, d, b, b, d, e)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(index)
  g.computeBoundingSphere()
  return g
}

/** The content box inside the frame (metres, centred on the panel), as the desktop's padding leaves it. */
export function forgedContentBox(width: number, height: number, pxPerMetre = 500, pad = 14) {
  const m = (px: number) => px / pxPerMetre
  const [bt, br, bb, bl] = FORGED_3D.frame.border
  const left = m(bl + pad), right = m(br + pad), top = m(bt + pad * 0.6), bottom = m(bb + pad * 0.6)
  return { width: width - left - right, height: height - top - bottom, x: (left - right) / 2, y: (bottom - top) / 2 }
}

export interface VRPanelFrameProps {
  width: number
  height: number
  /** Desktop CSS pixels per metre (the frame's borders and the page's inset scale with it). */
  pxPerMetre?: number
  /** The dark wash over the page picture (the desktop's 0.94). */
  wash?: number
  /** Placed at the content box's centre, at Z_CONTENT; a function gets the box's size. */
  children?: ReactNode | ((box: { width: number; height: number }) => ReactNode)
  /** Pointer events on the panel's body (so a ray stops on it): VR visionary's. */
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void
  name?: string
}

export function VRPanelFrame({ width, height, pxPerMetre = 500, wash = 0.94, children, onPointerDown, name }: VRPanelFrameProps) {
  const frameTex = useForgedTexture(FORGED_3D.frame.url)
  const pageTex = useForgedTexture(FORGED_3D.page)
  const m = (px: number) => px / pxPerMetre
  const frameGeometry = useMemo(() => {
    const [bt, br, bb, bl] = FORGED_3D.frame.border
    return nineSliceGeometry(width, height, [m(bt), m(br), m(bb), m(bl)], FORGED_3D.frame.slice, FORGED_3D.frame.size)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, pxPerMetre])
  useEffect(() => () => frameGeometry.dispose(), [frameGeometry])
  const inset = FORGED_3D.pageInset
  const pageW = width - m(inset.w), pageH = height - m(inset.h)
  const pageX = -width / 2 + m(inset.left) + pageW / 2
  const pageY = height / 2 - m(inset.top) - pageH / 2
  const box = forgedContentBox(width, height, pxPerMetre)
  return (
    <group name={name}>
      {/* The page picture (opaque; its back is the same dark page). */}
      <mesh position={[pageX, pageY, 0]} onPointerDown={onPointerDown} renderOrder={0}>
        <planeGeometry args={[pageW, pageH]} />
        <meshBasicMaterial map={pageTex ?? undefined} color={pageTex ? '#ffffff' : '#14120f'} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {/* The wash: the desktop's dark gradient over the picture, one flat layer here. */}
      <mesh position={[pageX, pageY, Z_WASH]} renderOrder={1}>
        <planeGeometry args={[pageW, pageH]} />
        <meshBasicMaterial color="#0b0c11" transparent opacity={wash} depthWrite={false} toneMapped={false} />
      </mesh>
      <group position={[box.x, box.y, Z_CONTENT]}>
        {typeof children === 'function' ? children({ width: box.width, height: box.height }) : children}
      </group>
      {frameTex && (
        <mesh geometry={frameGeometry} position={[0, 0, Z_FRAME]} renderOrder={3}>
          <meshBasicMaterial map={frameTex} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

export interface VRPlateProps {
  kind?: VRPlateKind
  label: string
  /** The small line under the label (the rail's sublabels). */
  sublabel?: string
  width: number
  height: number
  position?: [number, number, number]
  hover?: boolean
  pressed?: boolean
  /** Its menu is open: brighter, with the accent's glow. */
  active?: boolean
  /** The glow colour when lit or active (the desktop button's accent). */
  accent?: string
  /** Label height in metres (default: a third of the plate's height). */
  fontSize?: number
  /** For VR visionary's ray: lands in userData.vrId on the plate's mesh. */
  id?: string
  onClick?: (event: ThreeEvent<MouseEvent>) => void
  onPointerOver?: (event: ThreeEvent<PointerEvent>) => void
  onPointerOut?: (event: ThreeEvent<PointerEvent>) => void
}

/** A kit/rail plate with its label: the desktop's forged button, as a mesh. */
export function VRPlate({ kind = 'silver', label, sublabel, width, height, position = [0, 0, 0], hover, pressed, active, accent = '#f5c96a', fontSize, id, onClick, onPointerOver, onPointerOut }: VRPlateProps) {
  const plateTex = useForgedTexture(FORGED_3D.plates[kind])
  const silverTex = useForgedTexture(FORGED_3D.plates.silver)
  const lit = hover || active
  // brightness(1.22) hovered, 1.38 open (the desktop's filters); colour above 1 brightens the picture (toneMapped off).
  const k = active ? 1.38 : hover ? 1.22 : 1
  const size = fontSize ?? height * (sublabel ? 0.28 : 0.34)
  const dz = pressed ? -0.004 : 0
  const userData = useMemo(() => (id ? { vrId: id } : {}), [id])
  return (
    <group position={[position[0], position[1], position[2] + dz]}>
      {lit && (
        <mesh position={[0, 0, -0.001]} renderOrder={1}>
          <planeGeometry args={[width * 1.06, height * 1.12]} />
          <meshBasicMaterial color={accent} transparent opacity={active ? 0.45 : 0.32} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {/* Red plates sit on silver, as the desktop draws danger buttons. */}
      {kind === 'red' && silverTex && (
        <mesh renderOrder={2}>
          <planeGeometry args={[width, height]} />
          <meshBasicMaterial map={silverTex} transparent depthWrite={false} toneMapped={false} color={new THREE.Color(k, k, k)} />
        </mesh>
      )}
      <mesh userData={userData} onClick={onClick} onPointerOver={onPointerOver} onPointerOut={onPointerOut} position={[0, 0, 0.0005]} renderOrder={3}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={plateTex ?? undefined} color={plateTex ? new THREE.Color(k, k, k) : '#2b2a2e'} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <Text
        font={BASE + FORGED_3D.fonts.title}
        position={[0, sublabel ? height * 0.08 : 0, 0.002]}
        fontSize={size}
        letterSpacing={0.12}
        color={kind === 'red' ? '#ffc9b4' : lit ? '#fff3cf' : FORGED_3D.gold}
        outlineWidth={size * 0.04}
        outlineColor="#000000"
        anchorX="center"
        anchorY="middle"
        renderOrder={4}
      >
        {label.toUpperCase()}
      </Text>
      {sublabel && (
        <Text
          font={BASE + FORGED_3D.fonts.title}
          position={[0, -height * 0.2, 0.002]}
          fontSize={size * 0.55}
          letterSpacing={0.14}
          color="#ecdebe"
          fillOpacity={0.78}
          anchorX="center"
          anchorY="middle"
          renderOrder={4}
        >
          {sublabel.toUpperCase()}
        </Text>
      )}
    </group>
  )
}
