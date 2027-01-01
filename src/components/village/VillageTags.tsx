'use client'

// ░▒▓ VILLAGE TAGS — the name over each agent's head, and a quest marker when it wants the owner ▓▒░
// In the 3D picture, not HTML. The name has two styles (Settings > Agents, lib/village/tag-style.ts) and a size:
//   3D        real solid letters (three TextGeometry, bevelled), their sides 2.6 times darker than their faces;
//             one merged mesh per name, built once and cached. The default.
//   outlined  flat letters with a true outline: troika text (SDF), crisp at any distance.
// (Layered and crazy were taken out on 2026-11-19, and so was the sway of the 3D names: the owner found it annoying.)
// The status word under it is flat, outlined. The name turns to the camera; 3D names turn on the vertical axis only,
// so they stay upright.
// The marker, a 3D "!" or "?" with a rim in the agent's colour, is NOT turned to the camera: upright, it turns
// slowly on its own vertical axis and breathes.
// Cost: one or two draw calls per agent for the name, one for the status word, two for a marker (body and rim);
// no per-agent frame callbacks: one loop (VillageTagDriver) moves every tag.

import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, Text } from '@react-three/drei'
import { KitPanel } from '@/components/ui-kit'
import { WORLD_Z_RANGE } from '@/lib/ui-kit/layers'
import { useOasisVR } from '../../lib/vr-state'
import * as THREE from 'three'
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js'
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { SIDE_DARKER, TAG, divideColor, isQuietMarker, shadeColor, tagScale, tagText, type TagMarker } from '../../lib/village/village-tags'
import { getTagSettings, getTagSettingsVersion, subscribeTagSettings, type TagStyle } from '../../lib/village/tag-style'
import { measureVillageBody } from './village-companion'
import { BodyRetries } from '../../lib/village/body-retry'
import { getVillageAvatar } from './village-actions'
import { bodyHeightVersion, noteBodyHeight, noteBodyRadius, subscribeBodyHeights, villageBodyHeights } from './village-body-heights'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const FONT_FILES = {
  regular: `${BASE}/fonts/helvetiker_regular.typeface.json`,
  bold: `${BASE}/fonts/helvetiker_bold.typeface.json`,
} as const
/** The flat outlined style's font (an open-licence Inter Bold, served from here: nothing is fetched from a CDN). */
const TROIKA_FONT = `${BASE}/fonts/inter-latin-700.woff`
type FontKind = keyof typeof FONT_FILES

// ─── the fonts, loaded once each ────────────────────────────────────────────

const fonts: Partial<Record<FontKind, Font>> = {}
const fontPromises: Partial<Record<FontKind, Promise<Font | null>>> = {}

function loadFont(kind: FontKind): Promise<Font | null> {
  let promise = fontPromises[kind]
  if (!promise) {
    promise = new Promise(resolve => {
      new FontLoader().load(FONT_FILES[kind], loaded => { fonts[kind] = loaded; resolve(loaded) }, undefined, () => {
        console.warn(`[village] the tag font "${kind}" did not load`)
        resolve(null)
      })
    })
    fontPromises[kind] = promise
  }
  return promise
}

/** A font that did not arrive is asked for again a little later, so names come back without a reload. */
const fontRetries = new BodyRetries(kind => { delete fontPromises[kind as FontKind] })

function useFont(kind: FontKind | null): Font | null {
  const [ready, setReady] = useState<Font | null>(kind ? fonts[kind] ?? null : null)
  useEffect(() => {
    if (!kind) { setReady(null); return }
    let alive = true
    const ask = () => void loadFont(kind).then(loaded => {
      if (!alive) return
      if (loaded) setReady(loaded)
      else fontRetries.failed(kind, ask)
    })
    ask()
    return () => { alive = false; fontRetries.leave(kind, ask) }
  }, [kind])
  return kind ? fonts[kind] ?? ready : null
}

// ─── geometry: one mesh per piece of text, colours on the vertices ───────────

/** Every tag shares this material: the colours are per vertex, nothing is lit (readable at night). */
const tagMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
const textCache = new Map<string, THREE.BufferGeometry>()
const TEXT_CACHE_MAX = 200
const _color = new THREE.Color()

function remember(key: string, geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  textCache.set(key, geometry)
  // Names are few; an old one leaves when the cache is full.
  if (textCache.size > TEXT_CACHE_MAX) {
    const oldest = textCache.keys().next().value as string
    textCache.get(oldest)?.dispose()
    textCache.delete(oldest)
  }
  return geometry
}

function paint(geometry: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  if (flat !== geometry) geometry.dispose()
  const count = flat.attributes.position.count
  const colors = new Float32Array(count * 3)
  _color.set(hex)
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = _color.r
    colors[i * 3 + 1] = _color.g
    colors[i * 3 + 2] = _color.b
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  flat.deleteAttribute('uv')
  flat.deleteAttribute('normal')
  flat.clearGroups()
  return flat
}

/** The flat, layered style (and the status word): letters, a darker copy stepped behind when `extruded`, a black copy around. */
function layeredGeometry(loaded: Font, text: string, size: number, color: string, extruded: boolean): THREE.BufferGeometry {
  const key = `L\u0001${text}\u0001${size}\u0001${color}\u0001${extruded ? 1 : 0}`
  const cached = textCache.get(key)
  if (cached) return cached
  const flat = { font: loaded, size, height: 0.002, curveSegments: 3, bevelEnabled: false } as const
  const side = { ...flat, curveSegments: 1 } as const
  const depth = size * 0.16
  const parts: THREE.BufferGeometry[] = [paint(new TextGeometry(text, flat), color)]
  if (extruded) {
    for (let layer = 1; layer <= 3; layer += 1) {
      const step = (depth * layer) / 3
      parts.push(paint(new TextGeometry(text, side).translate(step * 0.55, -step * 0.55, -step), shadeColor(color)))
    }
  }
  const outline = new TextGeometry(text, { font: loaded, size, height: 0.002, curveSegments: 2, bevelEnabled: true, bevelThickness: 0.001, bevelSize: size * 0.085, bevelSegments: 1 })
  parts.push(paint(outline.translate(extruded ? depth * 0.3 : 0, extruded ? -depth * 0.3 : 0, -(extruded ? depth : 0) - 0.012), '#000000'))
  const merged = mergeGeometries(parts, false) as THREE.BufferGeometry
  parts.forEach(part => part.dispose())
  merged.computeBoundingBox()
  const box = merged.boundingBox as THREE.Box3
  merged.translate(-(box.min.x + box.max.x) / 2, 0, 0)
  merged.computeBoundingSphere()
  return remember(key, merged)
}

/**
 * Solid letters: the faces in `color`, the sides and bevel 2.6 times darker (each colour channel as you would
 * read it in a colour picker, divided by 2.6), so the depth reads at a glance. Centred on x and z.
 */
function solidGeometry(loaded: Font, text: string, size: number, color: string): THREE.BufferGeometry {
  const key = `S\u0001${text}\u0001${size}\u0001${color}`
  const cached = textCache.get(key)
  if (cached) return cached
  const depth = size * 0.34
  const geometry = new TextGeometry(text, {
    font: loaded, size, height: depth, curveSegments: 3,
    bevelEnabled: true, bevelThickness: size * 0.035, bevelSize: size * 0.025, bevelOffset: 0, bevelSegments: 1,
  })
  const position = geometry.attributes.position
  geometry.computeBoundingBox()
  const box = geometry.boundingBox as THREE.Box3
  geometry.translate(-(box.min.x + box.max.x) / 2, 0, -depth / 2)
  const face = new THREE.Color(color)
  const side = new THREE.Color(divideColor(color, SIDE_DARKER))
  const colors = new Float32Array(position.count * 3)
  // Group 0 is the front and back faces, group 1 the sides (and the bevel).
  const sideOf = new Uint8Array(position.count)
  for (const group of geometry.groups) {
    if (group.materialIndex === 1) sideOf.fill(1, group.start, group.start + group.count)
  }
  for (let i = 0; i < position.count; i += 1) {
    const c = sideOf[i] ? side : face
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  geometry.clearGroups()
  geometry.computeBoundingSphere()
  return remember(key, geometry)
}

/** Triangle count of the geometry for a name in a style (for the cost numbers in the notes). */
export function tagTriangleCount(style: TagStyle, text: string): number {
  const size = TAG.nameSize
  let vertices = 0
  if (style === 'extruded' && fonts.bold) vertices = solidGeometry(fonts.bold, text, size, '#ffffff').attributes.position.count
  return Math.round(vertices / 3)
}

// The markers: one extruded glyph each, shared by every agent; a body material per status colour, a rim per agent colour.
const markerGeometry = new Map<string, THREE.BufferGeometry>()
const markerMaterial = new Map<string, THREE.MeshStandardMaterial>()
const rimMaterial = new Map<string, THREE.MeshBasicMaterial>()

function markerGeometryFor(loaded: Font, glyph: string): THREE.BufferGeometry {
  let geometry = markerGeometry.get(glyph)
  if (!geometry) {
    geometry = new TextGeometry(glyph, { font: loaded, size: TAG.markerSize, height: TAG.markerSize * 0.2, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 2 })
    geometry.center()
    markerGeometry.set(glyph, geometry)
  }
  return geometry
}

// The quiet tick (it finished, he has not looked): a small check mark, still and facing the camera, dimmer than a
// marker; nothing to chase (the owner, 2026-11-21: finished reports are not "I need you").
let tickGeometry: THREE.BufferGeometry | null = null
const tickMaterial = new Map<string, THREE.MeshStandardMaterial>()

function tickGeometryFor(): THREE.BufferGeometry {
  if (!tickGeometry) {
    const w = TAG.markerSize * 0.5
    const shape = new THREE.Shape()
    // A check mark as one outline: the short stroke down to the bottom, the long stroke up to the right.
    shape.moveTo(-0.5 * w, 0.02 * w)
    shape.lineTo(-0.16 * w, -0.34 * w)
    shape.lineTo(0.55 * w, 0.42 * w)
    shape.lineTo(0.42 * w, 0.55 * w)
    shape.lineTo(-0.16 * w, -0.08 * w)
    shape.lineTo(-0.37 * w, 0.15 * w)
    shape.closePath()
    tickGeometry = new THREE.ExtrudeGeometry(shape, { depth: w * 0.12, bevelEnabled: false })
    tickGeometry.center()
  }
  return tickGeometry
}

function tickMaterialFor(color: string): THREE.MeshStandardMaterial {
  let material = tickMaterial.get(color)
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.6, transparent: true, opacity: 0.8, toneMapped: false })
    tickMaterial.set(color, material)
  }
  return material
}

function markerMaterialFor(color: string): THREE.MeshStandardMaterial {
  let material = markerMaterial.get(color)
  if (!material) {
    // Its own light: readable at night, and it glows through the bloom.
    material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.25, toneMapped: false })
    markerMaterial.set(color, material)
  }
  return material
}

/** The rim: the same glyph a little larger, drawn from the inside only, so it shows as an outline in the agent's colour. */
function rimMaterialFor(color: string): THREE.MeshBasicMaterial {
  let material = rimMaterial.get(color)
  if (!material) {
    material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, toneMapped: false })
    rimMaterial.set(color, material)
  }
  return material
}

// ─── the one loop ───────────────────────────────────────────────────────────

interface TagEntry {
  agentId: string
  /** At the top of the body, in the agent's group; never turned. */
  root: THREE.Group
  /** The name and the status word: turned to the camera, scaled. */
  board: THREE.Group
  /** Carries the marker up above the name, scaled with it. */
  holder: THREE.Group
  /** The marker itself: turns on its own vertical axis. */
  spin: THREE.Object3D | null
  top: number
  measured: boolean
  tries: number
  nextMeasureAt: number
  phase: number
}

// ─── the T / E / F keys over the agent the owner is near (the bottom banner's three keys, in the world) ─────

// The letters are the keys Settings > Controls has when the row is first built (V talks by default since 30 Nov; a
// rebinding shows after a reload: the row is one cached geometry).
const KEYS = [
  { id: 'talk', word: 'talk', accent: '#34d399' },
  { id: 'use', word: 'write', accent: '#38bdf8' },
  { id: 'focus', word: 'full', accent: '#c084fc' },
] as const
let keysGeometry: THREE.BufferGeometry | null = null

/** The row of three keycaps with their words, centred on x, its bottom at y = 0: one geometry, colours on the vertices. */
function keysRowGeometry(bold: Font, regular: Font): THREE.BufferGeometry {
  if (keysGeometry) return keysGeometry
  const cap = 0.2
  const parts: THREE.BufferGeometry[] = []
  const blocks: Array<{ width: number; build: (x: number) => void }> = KEYS.map(item => {
    const word = layeredGeometry(regular, item.word, 0.075, '#f1f5f9', false).clone()
    word.computeBoundingBox()
    const wordBox = word.boundingBox as THREE.Box3
    const wordWidth = wordBox.max.x - wordBox.min.x
    return {
      width: cap + 0.05 + wordWidth,
      build: (x: number) => {
        const mid = x + cap / 2
        // An accent plate behind the cap (its rim), the dark cap, the letter on it in the accent colour.
        parts.push(paint(new THREE.BoxGeometry(cap + 0.03, cap + 0.03, 0.02).translate(mid, cap / 2, -0.035), item.accent))
        parts.push(paint(new RoundedBoxGeometry(cap, cap, 0.06, 2, 0.03).translate(mid, cap / 2, 0), '#0f172a'))
        const letter = new TextGeometry(keyShort(controlCode(item.id)), { font: bold, size: 0.12, height: 0.02, curveSegments: 3, bevelEnabled: false })
        letter.computeBoundingBox()
        const lb = letter.boundingBox as THREE.Box3
        letter.translate(mid - (lb.min.x + lb.max.x) / 2, cap / 2 - (lb.min.y + lb.max.y) / 2, 0.032)
        parts.push(paint(letter, item.accent))
        parts.push(word.translate(x + cap + 0.05 - wordBox.min.x, cap / 2 - 0.035, 0))
      },
    }
  })
  const gap = 0.12
  const total = blocks.reduce((sum, block) => sum + block.width, 0) + gap * (blocks.length - 1)
  let x = -total / 2
  for (const block of blocks) {
    block.build(x)
    x += block.width + gap
  }
  keysGeometry = mergeGeometries(parts, false) as THREE.BufferGeometry
  parts.forEach(part => part.dispose())
  keysGeometry.computeBoundingSphere()
  return keysGeometry
}

// ─── how high each tag reaches (the desk screen keeps clear of it) ──────────────────────────────────

/**
 * How high above the agent's feet its tag reaches at the chosen size, marker included (its slot is kept whether
 * or not a marker shows): the desk screen over it stays above this (VillageWorld).
 */
export function useVillageTagReach(agentId: string): number {
  useSyncExternalStore(subscribeBodyHeights, bodyHeightVersion, () => 0)
  useSyncExternalStore(subscribeTagSettings, getTagSettingsVersion, () => 0)
  return villageTagReach(agentId)
}

/** The same, read now (for code that runs every few frames rather than in a render). */
export function villageTagReach(agentId: string): number {
  return (villageBodyHeights.get(agentId) ?? TAG.defaultTop) + (TAG.markerAt + TAG.markerSize / 2) * getTagSettings().size
}

/** Where a desk screen floats over its agent (station-local), clear of everything its tag can show. */
export function deskScreenHeight(reach: number, base: number, halfHeight: number): number {
  return Math.max(base, reach + halfHeight + 0.08)
}

const tags = new Set<TagEntry>()
const _rootQuat = new THREE.Quaternion()
const _facing = new THREE.Quaternion()
const _world = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _tagCameraPosition = new THREE.Vector3()
const _tagCameraQuaternion = new THREE.Quaternion()
const _tagCameraForward = new THREE.Vector3()

/** Mounted once with the village: every name faces the camera, far ones grow, markers turn and breathe. */
export function VillageTagDriver() {
  useFrame(({ camera, clock }) => {
    if (!tags.size) return
    camera.getWorldPosition(_tagCameraPosition)
    camera.getWorldQuaternion(_tagCameraQuaternion)
    camera.getWorldDirection(_tagCameraForward)
    const t = clock.elapsedTime
    const { style, size } = getTagSettings()
    const solid = style === 'extruded'
    for (const tag of tags) {
      const root = tag.root
      if (!root.parent) continue
      // The body may still be loading: look again twice a second until its height is known.
      if (!tag.measured && t >= tag.nextMeasureAt) {
        tag.nextMeasureAt = t + 0.5
        const body = measureVillageBody(tag.agentId)
        if (body) {
          // The stand-in shown while the body loads has no skeleton: use its height for now, and keep looking
          // (a body without any skeleton is taken as it is after ten seconds).
          tag.tries += 1
          tag.top = body.top
          noteBodyHeight(tag.agentId, body.top)
          if (body.rigged) noteBodyRadius(tag.agentId, body.radius, getVillageAvatar(tag.agentId), true)
          tag.measured = body.rigged || tag.tries > 20
          root.position.y = body.top
        }
      }
      root.getWorldPosition(_world)
      const distance = _world.distanceTo(_tagCameraPosition)
      const depth = _world.sub(_tagCameraPosition).dot(_tagCameraForward)
      _world.add(_tagCameraPosition)
      // Looking down, the top of the sign (the marker) is nearer than its foot: count that in.
      const lean = (TAG.markerAt + TAG.markerSize / 2) * size * Math.max(0, -_tagCameraForward.y)
      const scale = tagScale(distance, depth, lean) * size
      if (tag.board.scale.x !== scale) tag.board.scale.setScalar(scale)
      root.getWorldQuaternion(_rootQuat)
      if (solid) {
        // Upright: only turned about the vertical axis, towards the camera (no sway: the owner found it annoying).
        const yaw = Math.atan2(_tagCameraPosition.x - _world.x, _tagCameraPosition.z - _world.z)
        _facing.setFromAxisAngle(_up, yaw)
        tag.board.quaternion.copy(_rootQuat).invert().multiply(_facing)
      } else {
        // The flat styles are cards: the camera's own orientation, undone by whatever turns the agent.
        tag.board.quaternion.copy(_rootQuat).invert().multiply(_tagCameraQuaternion)
      }
      if (tag.holder.scale.x !== scale) {
        tag.holder.scale.setScalar(scale)
        tag.holder.position.y = TAG.markerAt * scale
      }
      const spin = tag.spin
      if (spin) {
        // Its own vertical axis, slowly, whatever the camera does; and it breathes.
        spin.rotation.y = t * 0.9 + tag.phase
        spin.scale.setScalar(1 + Math.sin(t * 2.2 + tag.phase) * 0.07)
      }
    }
  })
  return null
}

// ─── one agent's tag ────────────────────────────────────────────────────────

const NO_RAYCAST = () => {}

// A roof can hide the sign while the person underneath is in plain view. Keep the line anchored
// above their name but readable through the lintel, and at a stable size as the camera moves.
const welcomeAt = new THREE.Vector3()
function greetingPosition(anchor: THREE.Object3D, camera: THREE.Camera, size: { width: number; height: number }) {
  welcomeAt.setFromMatrixPosition(anchor.matrixWorld).project(camera)
  const x = (1 + welcomeAt.x) * size.width / 2
  const y = (1 - welcomeAt.y) * size.height / 2
  const edge = Math.min(196, size.width * 0.44)
  // Html retains the previous coordinates to check for movement.
  if (x < 0 || x > size.width || y < 0 || y > size.height) return [-500, -500]
  return [THREE.MathUtils.clamp(x, edge, size.width - edge), Math.max(148, y)]
}

function HomeGreeting({ line, quietMark }: { line: string; quietMark: boolean }) {
  const vr = useOasisVR(s => s.active)
  const y = quietMark ? TAG.markerAt + TAG.markerSize / 2 : TAG.nameAt + 0.29
  if (!vr) return (
    <Html position={[0, y, 0]} calculatePosition={greetingPosition} zIndexRange={WORLD_Z_RANGE}
      style={{ pointerEvents: 'none', userSelect: 'none', transform: 'translate(-50%, calc(-100% - 5px))' }}>
      <KitPanel data-home-greeting="" data-compact="" style={{ width: 'min(370px, 82vw)', pointerEvents: 'none', paddingTop: 6 }}>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.32, textAlign: 'center', overflowWrap: 'anywhere' }}>{line}</div>
      </KitPanel>
    </Html>
  )
  return (
    <Text name="village-home-greeting" font={TROIKA_FONT} fontSize={0.19} maxWidth={4} textAlign="center"
      color="#ffffff" outlineWidth="14%" outlineColor="#000000" anchorX="center" anchorY="bottom"
      position={[0, y, 0]} raycast={NO_RAYCAST} material-toneMapped={false}
      material-depthTest={false} material-depthWrite={false} renderOrder={1000}>
      {line}
    </Text>
  )
}

export function VillageTag({ agentId, name, nameRef, color, rim, status, statusColor, marker, avatarKey, x, z, keys = false, greeting }: {
  nameRef?: React.RefObject<THREE.Mesh>
  greeting?: string
  /** The owner is near it (its T / E / F work): the keys show over its head. */
  keys?: boolean
  agentId: string
  name: string
  /** The agent's colour, lightened to read on any background (village-tags.ts readableAccent). */
  color: string
  /** The agent's own colour as picked: the marker's rim. */
  rim: string
  /** The status word ("working", "waiting for you"…), or empty. */
  status: string
  statusColor: string
  marker: TagMarker | null
  /** Changes when the agent wears another body: its height is measured again. */
  avatarKey: string
  /** Where the avatar stands in its station (the tag is a child of the group that moves with it). */
  x: number
  z: number
}) {
  useSyncExternalStore(subscribeTagSettings, getTagSettingsVersion, () => 0)
  const { style } = getTagSettings()
  const regular = useFont(style === 'outline' && !keys ? null : 'regular')
  const bold = useFont(style === 'extruded' || (marker && marker !== 'tick') || keys ? 'bold' : null)
  const root = useRef<THREE.Group>(null)
  const board = useRef<THREE.Group>(null)
  const holder = useRef<THREE.Group>(null)
  const spinRef = useRef<THREE.Group>(null)
  const entry = useRef<TagEntry | null>(null)

  const plainName = tagText(name)
  const plainStatus = tagText(status, 34)
  const nameGeometry = useMemo(() => {
    if (!plainName) return null
    if (style === 'extruded' && bold) return solidGeometry(bold, plainName, TAG.nameSize, color)
    return null
  }, [style, bold, plainName, color])
  const statusGeometry = useMemo(
    () => (style !== 'outline' && regular && plainStatus ? layeredGeometry(regular, plainStatus, TAG.statusSize, statusColor, false) : null),
    [style, regular, plainStatus, statusColor],
  )

  useEffect(() => {
    if (!root.current || !board.current || !holder.current) return
    let sum = 0
    for (let i = 0; i < agentId.length; i += 1) sum += agentId.charCodeAt(i)
    root.current.position.y = TAG.defaultTop
    root.current.userData.oasisVillageAgentId = agentId
    const tag: TagEntry = { agentId, root: root.current, board: board.current, holder: holder.current, spin: null, top: TAG.defaultTop, measured: false, tries: 0, nextMeasureAt: 0, phase: (sum % 63) / 10 }
    entry.current = tag
    tags.add(tag)
    return () => {
      tags.delete(tag)
      entry.current = null
    }
  }, [agentId])

  // Another body: measure its height again.
  useEffect(() => {
    if (entry.current) {
      entry.current.measured = false
      entry.current.tries = 0
    }
  }, [avatarKey])

  // The marker comes and goes with the status.
  useEffect(() => {
    if (entry.current) entry.current.spin = spinRef.current
  }, [marker, bold])

  // Loud ("?" a card, "!" an error) spin over the head; the missions' number is quiet: small, still, dim, facing him.
  const quietCount = marker && marker.startsWith('#') ? marker.slice(1) : null
  const markerGeo = marker && !isQuietMarker(marker) && bold ? markerGeometryFor(bold, marker) : null
  const countGeo = quietCount && bold ? markerGeometryFor(bold, quietCount) : null
  return (
    <group ref={root} position-x={x} position-z={z} name="village-tag">
      <group ref={board}>
        {keys && greeting && (!marker || isQuietMarker(marker)) && (
          <Suspense fallback={null}><HomeGreeting line={greeting} quietMark={!!marker} /></Suspense>
        )}
        {style === 'outline' ? (
          // Its own boundary: while the font file loads only these words wait, not the whole scene.
          <Suspense fallback={null}>
            {plainStatus && (
              <Text name="village-tag-status" font={TROIKA_FONT} fontSize={TAG.statusSize * 1.05} color={statusColor} outlineWidth="14%" outlineColor="#000000" anchorX="center" anchorY="bottom" position={[0, TAG.statusAt, 0]} raycast={NO_RAYCAST} material-toneMapped={false}>
                {plainStatus}
              </Text>
            )}
            {plainName && (
              <Text ref={nameRef} name="village-tag-name" font={TROIKA_FONT} fontSize={TAG.nameSize * 1.05} color={color} outlineWidth="12%" outlineColor="#000000" anchorX="center" anchorY="bottom" position={[0, TAG.nameAt, 0]} raycast={NO_RAYCAST} material-toneMapped={false}>
                {plainName}
              </Text>
            )}
          </Suspense>
        ) : (
          <>
            {statusGeometry && <mesh name="village-tag-status" geometry={statusGeometry} material={tagMaterial} position={[0, TAG.statusAt, 0]} raycast={NO_RAYCAST} />}
            {nameGeometry && <mesh ref={nameRef} name="village-tag-name" geometry={nameGeometry} material={tagMaterial} position={[0, TAG.nameAt, 0]} raycast={NO_RAYCAST} />}
          </>
        )}
        {/* Finished, not looked at: the quiet tick where a marker would be, still and facing the camera. */}
        {countGeo && (
          <mesh name="village-tag-missions" geometry={countGeo} material={tickMaterialFor('#fbbf24')} position={[0, TAG.markerAt, 0]} scale={0.45} raycast={NO_RAYCAST} />
        )}
        {marker === 'tick' && (
          <mesh name="village-tag-tick" geometry={tickGeometryFor()} material={tickMaterialFor(statusColor)} position={[0, TAG.markerAt, 0]} raycast={NO_RAYCAST} />
        )}
        {/* T / E / F, just over its head, in the slot kept for them under the status word. */}
        {keys && bold && regular && (
          <mesh name="village-keys" geometry={keysRowGeometry(bold, regular)} material={tagMaterial} position={[0, TAG.keysAt, 0]} raycast={NO_RAYCAST} />
        )}
      </group>
      <group ref={holder} position={[0, TAG.markerAt, 0]}>
        {markerGeo && (
          <group ref={spinRef} name="village-tag-marker">
            <mesh geometry={markerGeo} material={markerMaterialFor(statusColor)} raycast={NO_RAYCAST} />
            <mesh geometry={markerGeo} material={rimMaterialFor(rim)} scale={1.17} raycast={NO_RAYCAST} />
          </group>
        )}
      </group>
    </group>
  )
}
