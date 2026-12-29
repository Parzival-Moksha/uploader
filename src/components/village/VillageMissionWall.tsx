'use client'

// ░▒▓ VILLAGE MISSION WALL — every mission as a framed panel behind Anorak's desk ▓▒░
// Mounted inside the village's R3F layer. The FPS mission found the Oasis main-thread bound (every
// object and every draw call adds up), so the whole wall is four draw calls, whatever its size:
//   · the frames: one instanced mesh;
//   · the faces (card + TL;DR caption): one mesh, printed into one canvas texture, redrawn only when a
//     mission changes on disk;
//   · the titles, spelled out in 3D letters: one merged mesh for open missions, one for done ones.
// No drei <Html>, no SDF text objects, no useFrame, no click targets.

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js'
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useOasisStore } from '../../store/oasisStore'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { agentAvatarLabel } from '../../lib/agent-avatar-catalog'
import { galleryArrowGlyphs } from '../../lib/village/mindcraft-title-glyphs'
import { resolveAsker } from '../../lib/village/carbon-missions'
import { getVillageIdentity, subscribeVillageIdentity } from '../../lib/village/village-identity-client'
import { plazaCenter, villageAgentKey, type Vec3, type VillageOrigin, type VillageRosterAgent } from '../../lib/village/village-layout'
import {
  MISSION_COLUMN_COLOR,
  MISSION_FACE,
  MISSION_PANEL,
  layoutMissionWall,
  missionAtlasGrid,
  missionAtlasTile,
  missionPanelScale,
  missionPosterWords,
  wrapByWidth,
  type Mission,
  type MissionAtlasGrid,
  type MissionColumn,
  type MissionPanelLayout,
} from '../../lib/village/village-missions'
import type { VillageStationPlacement } from './village-actions'
import { cancelMissionEditing, getMissionState, setMissionPanels, subscribeMissions, type MissionPanelPlacement } from './village-mission-store'
import { WorkVowClock3D } from './WorkVowClock3D'
import { LettersNet, PlainLetters } from '../forge/LettersNet'
import { BodyRetries } from '../../lib/village/body-retry'
import { getVillageAvatar, isTypingTarget } from './village-actions'
import { GALLERY_FRAME_HEIGHT, GALLERY_FRAME_WIDTH, galleryDeparturePose, galleryDepartingFrames, galleryFrameUnderLook, galleryTitleLines, layoutMindcraftGallery, type GalleryFrame, type GalleryPanel } from '../../lib/village/mindcraft-gallery'
import { useInputManager } from '../../lib/input-manager'
import { matchesControl } from '../../lib/controls/keybindings'
import { getPlayerAvatarPose, getPlayerCinematic } from '../../lib/player-avatar-runtime'
import { CarbonMissionView } from './CarbonMissions'
import { applySavedCarbonScore, primaryMissionAgent } from '../../lib/village/mission-list'
import { MissionSheet } from './VillageMissionSheet'
import { NOW_CHANGED, nowChanged } from './NowMissions'
import { watchGalleryMissions, type GalleryMissionLists } from '../../lib/village/mindcraft-gallery-data'
import galleryDetailStyles from './MindcraftGalleryDetail.module.css'

const TITLE_FONT = '/fonts/helvetiker_regular.typeface.json'
const TITLE_FALLBACK_FONT = '/fonts/gentilis_bold.typeface.json'
/** The two fonts of the titles are one loader entry, so they are forgotten and asked for again together. */
const TITLE_FONTS = `${TITLE_FONT}|${TITLE_FALLBACK_FONT}`
const wallFontRetries = new BodyRetries(fonts => useLoader.clear(FontLoader, fonts.split('|')))
const TITLE_SIZE = 0.16
const TITLE_DEPTH = 0.05
const TITLE_MAX_WIDTH = 2.4
const TITLE_LINE = TITLE_SIZE * 1.45
const GALLERY_TITLE_MAX_HEIGHT = 0.58
const FRAME_COLOR = '#1b2230'
const CARD_TINT: Record<MissionColumn, string> = { doing: '#2a1c06', 'to do': '#071c2c', done: '#161b24' }
const FRAME_HEIGHT = MISSION_FACE.height + MISSION_PANEL.border * 2
const FRAME_CENTER_Y = MISSION_PANEL.bottomY + FRAME_HEIGHT / 2
const FACE_Z = MISSION_PANEL.depth / 2 + 0.004
const GALLERY_FOCUS_LAYER = 'mindcraft-gallery-focus'
const DETAIL_PX = { width: 720, height: 760 }
const DETAIL_HEIGHT = GALLERY_FRAME_HEIGHT
const DETAIL_WIDTH = DETAIL_HEIGHT * DETAIL_PX.width / DETAIL_PX.height
const DETAIL_OFFSET = 0.02

const NO_RAYCAST = () => {}

interface WallPanel extends MissionPanelLayout {
  mission: Mission
  /** Foot of the panel, terrain included. */
  ground: Vec3
  /** Bigger for a higher priority (missionPanelScale). */
  scale: number
  galleryPerson?: { name: string; portrait: string | null; label: 'Asked by' | 'Assigned to' }
}

const SCALE = new THREE.Vector3()

function panelMatrix(panel: WallPanel, target = new THREE.Matrix4()): THREE.Matrix4 {
  return target.makeRotationY(panel.rotationY).scale(SCALE.setScalar(panel.scale)).setPosition(panel.ground[0], panel.ground[1] + panel.lift, panel.ground[2])
}

// ─── the faces: every card and caption printed into one texture ─────────────

const FONT_DISPLAY = 'Bahnschrift, "Barlow Condensed", "Segoe UI", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

function bodyFont(): string {
  let grotesk = ''
  try {
    grotesk = getComputedStyle(document.body).getPropertyValue('--font-space-grotesk').trim()
      || getComputedStyle(document.documentElement).getPropertyValue('--font-space-grotesk').trim()
  } catch { /* no styles yet */ }
  return `${grotesk ? `${grotesk}, ` : ''}"Segoe UI", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

// Pictures, loaded once per URL (the URL carries the file's modified time).
const pictureCache = new Map<string, HTMLImageElement | null>()

function loadPicture(url: string): Promise<void> {
  if (pictureCache.has(url)) return Promise.resolve()
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => { pictureCache.set(url, image); resolve() }
    image.onerror = () => { pictureCache.set(url, null); resolve() }
    image.src = url
  })
}

function drawPicture(ctx: CanvasRenderingContext2D, panel: WallPanel, x: number, y: number, width: number, height: number): void {
  const { mission, dimmed } = panel
  const image = mission.pictureUrl ? pictureCache.get(mission.pictureUrl) : null
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, width, height)
  ctx.clip()
  if (image) {
    const scale = panel.galleryPerson
      ? Math.min(width / image.naturalWidth, height / image.naturalHeight)
      : Math.max(width / image.naturalWidth, height / image.naturalHeight)
    const w = image.naturalWidth * scale
    const h = image.naturalHeight * scale
    ctx.fillStyle = '#05070d'
    ctx.fillRect(x, y, width, height)
    ctx.globalAlpha = dimmed ? 0.45 : 1
    ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h)
  } else {
    const color = MISSION_COLUMN_COLOR[mission.column]
    const fill = ctx.createLinearGradient(x, y, x + width, y + height)
    fill.addColorStop(0, CARD_TINT[mission.column])
    fill.addColorStop(1, '#05070d')
    ctx.fillStyle = fill
    ctx.fillRect(x, y, width, height)
    if (panel.galleryPerson) {
      ctx.fillStyle = '#b7c8db'
      ctx.font = '600 ' + Math.round(width * 0.06) + 'px ' + FONT_DISPLAY
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('Cover pending', x + width / 2, y + height / 2)
      ctx.restore()
      return
    }
    const words = missionPosterWords(mission.title)
    const lines = words.length === 3 ? [words[0], `${words[1]} ${words[2]}`] : words.length === 2 ? words : [words[0] || '?']
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.globalAlpha = dimmed ? 0.4 : 0.95
    // As big as fits: the widest line fills the width, up to what the height holds.
    let size = Math.floor((height * 0.8) / lines.length)
    ctx.font = `700 ${size}px ${FONT_DISPLAY}`
    const widest = Math.max(...lines.map(line => ctx.measureText(line).width))
    if (widest > width * 0.9) size = Math.floor(size * (width * 0.9) / widest)
    ctx.font = `700 ${size}px ${FONT_DISPLAY}`
    const top = y + height / 2 - ((lines.length - 1) * size * 1.02) / 2
    lines.forEach((line, index) => ctx.fillText(line, x + width / 2, top + index * size * 1.02 + size * 0.04))
  }
  ctx.restore()
}

function drawGalleryPerson(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, m: number, person: NonNullable<WallPanel['galleryPerson']>) {
  if (!person.name) return
  const diameter = m * 0.24
  const inset = m * 0.12
  const left = x + inset
  const portrait = person.portrait ? pictureCache.get(person.portrait) : null
  let labelX = left
  if (portrait) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(left + diameter / 2, y, diameter / 2, 0, Math.PI * 2)
    ctx.clip()
    const scale = Math.max(diameter / portrait.naturalWidth, diameter / portrait.naturalHeight)
    const w = portrait.naturalWidth * scale
    const h = portrait.naturalHeight * scale
    ctx.drawImage(portrait, left + (diameter - w) / 2, y - h / 2, w, h)
    ctx.restore()
    labelX += diameter + inset
  }
  ctx.textAlign = 'left'
  ctx.font = '600 ' + Math.round(m * 0.086) + 'px ' + FONT_DISPLAY
  ctx.fillStyle = '#e2e8f0'
  ctx.fillText(fitText(ctx, person.label + ' ' + person.name, x + width - inset - labelX), labelX, y)
}

/** One panel's face at (x, y) in the texture: the picture, the card with the numbers, the TL;DR caption. */
function drawFace(ctx: CanvasRenderingContext2D, panel: WallPanel, x: number, y: number, grid: MissionAtlasGrid, body: string): void {
  const { mission, dimmed } = panel
  const m = grid.pxPerMeter
  const width = grid.tileWidth
  const cardHeight = Math.round(MISSION_PANEL.cardHeight * m)
  const gap = Math.round(MISSION_PANEL.gap * m)
  const color = MISSION_COLUMN_COLOR[mission.column]
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, width, grid.tileHeight)
  ctx.clip()
  ctx.fillStyle = FRAME_COLOR
  ctx.fillRect(x, y, width, grid.tileHeight)

  // The picture: what you recognise from across the plaza. No picture yet: the title's big words.
  const pictureHeight = panel.galleryPerson
    ? grid.tileHeight - cardHeight - gap
    : Math.round(MISSION_PANEL.pictureHeight * m)
  const tileBottom = y + grid.tileHeight
  drawPicture(ctx, panel, x, y, width, pictureHeight)
  y += pictureHeight + gap

  // The card: the numbers.
  ctx.fillStyle = CARD_TINT[mission.column]
  ctx.fillRect(x, y, width, cardHeight)
  const strip = Math.round(0.2 * m)
  ctx.globalAlpha = dimmed ? 0.55 : 1
  ctx.fillStyle = color
  ctx.fillRect(x, y, width, strip)
  ctx.globalAlpha = 1
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#0b1020'
  ctx.font = `700 ${Math.round(0.105 * m)}px ${FONT_DISPLAY}`
  const label = `${mission.column.toUpperCase()}${mission.state !== mission.column ? `  ·  ${mission.state}` : ''}`
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(0.014 * m)}px` } catch { /* older browsers */ }
  ctx.fillText(label, x + 0.09 * m, y + strip / 2 + 1)
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px' } catch { /* older browsers */ }

  ctx.textAlign = 'center'
  ctx.globalAlpha = dimmed ? 0.5 : 1
  ctx.fillStyle = color
  ctx.font = `700 ${Math.round((panel.galleryPerson ? 0.30 : 0.36) * m)}px ${FONT_DISPLAY}`
  ctx.fillText(mission.priority === null ? '–' : mission.priority.toFixed(2), x + width / 2, y + strip + 0.2 * m)
  ctx.fillStyle = '#e2e8f0'
  ctx.globalAlpha = dimmed ? 0.45 : 0.85
  ctx.font = `500 ${Math.round(0.082 * m)}px ${body}`
  const score = mission.ease !== null && mission.impact !== null && mission.urgency !== null
    ? `ease ${mission.ease}  ·  impact ${mission.impact}  ·  urgency ${mission.urgency}`
    : 'no score yet'
  ctx.fillText(score, x + width / 2, y + cardHeight - (panel.galleryPerson ? 0.3 : 0.2) * m)
  if (panel.galleryPerson) {
    ctx.globalAlpha = 1
    drawGalleryPerson(ctx, x, y + cardHeight - 0.14 * m, width, m, panel.galleryPerson)
    ctx.restore()
    return
  }
  ctx.globalAlpha = dimmed ? 0.4 : 0.65
  ctx.font = `500 ${Math.round(0.072 * m)}px ${body}`
  ctx.fillText(fitText(ctx, mission.who || 'nobody yet', width - 0.2 * m), x + width / 2, y + cardHeight - 0.08 * m)

  // The caption plate: the TL;DR, printed under the card.
  const captionTop = y + cardHeight + gap
  const captionHeight = tileBottom - captionTop
  ctx.globalAlpha = 1
  ctx.fillStyle = '#0a0f1c'
  ctx.fillRect(x, captionTop, width, captionHeight)
  ctx.fillStyle = '#f1f5f9'
  ctx.globalAlpha = dimmed ? 0.5 : 0.95
  const size = Math.round(0.09 * m)
  const lineHeight = Math.round(size * 1.28)
  ctx.font = `500 ${size}px ${body}`
  const maxLines = Math.max(1, Math.floor((captionHeight - 0.06 * m) / lineHeight))
  const lines = wrapByWidth(mission.tldr || 'No TL;DR yet.', width - 0.16 * m, maxLines, text => ctx.measureText(text).width)
  const top = captionTop + (captionHeight - lines.length * lineHeight) / 2 + lineHeight / 2
  lines.forEach((line, index) => ctx.fillText(line, x + width / 2, top + index * lineHeight))
  ctx.restore()
}

/** One quad per panel, in world space, each mapped to its tile of the texture. */
function faceGeometry(panels: WallPanel[], grid: MissionAtlasGrid): THREE.BufferGeometry {
  const positions = new Float32Array(panels.length * 12)
  const uvs = new Float32Array(panels.length * 8)
  const indices: number[] = []
  const matrix = new THREE.Matrix4()
  const corner = new THREE.Vector3()
  const halfWidth = MISSION_FACE.width / 2
  const y0 = MISSION_FACE.bottomY
  const y1 = y0 + MISSION_FACE.height
  panels.forEach((panel, index) => {
    panelMatrix(panel, matrix)
    const tile = missionAtlasTile(grid, index)
    // Keep the gallery's solid cover colour out of neighbouring atlas tiles at walking distance.
    const inset = panel.galleryPerson ? 2 : 0
    const u0 = (tile.x + inset) / grid.width
    const u1 = (tile.x + grid.tileWidth - inset) / grid.width
    const v1 = 1 - (tile.y + inset) / grid.height
    const v0 = 1 - (tile.y + grid.tileHeight - inset) / grid.height
    const corners: Array<[number, number, number, number]> = [[-halfWidth, y0, u0, v0], [halfWidth, y0, u1, v0], [halfWidth, y1, u1, v1], [-halfWidth, y1, u0, v1]]
    corners.forEach(([cx, cy, u, v], i) => {
      corner.set(cx, cy, FACE_Z).applyMatrix4(matrix)
      positions.set([corner.x, corner.y, corner.z], index * 12 + i * 3)
      uvs.set([u, v], index * 8 + i * 2)
    })
    const base = index * 4
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

function WallFaces({ panels, fading = false }: { panels: WallPanel[]; fading?: boolean }) {
  const maxTextureSize = useThree(s => s.gl.capabilities.maxTextureSize)
  const anisotropy = useThree(s => s.gl.capabilities.getMaxAnisotropy())
  const invalidate = useThree(s => s.invalidate)
  const grid = useMemo(() => missionAtlasGrid(panels.length, Math.min(4096, maxTextureSize)), [panels.length, maxTextureSize])
  const atlas = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = grid.width
    canvas.height = grid.height
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(8, anisotropy)
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: fading, depthWrite: !fading })
    return { canvas, texture, material }
  }, [grid, anisotropy, fading])
  useEffect(() => () => {
    atlas.texture.dispose()
    atlas.material.dispose()
  }, [atlas])

  // Print the faces: now, and again once the page's fonts are in.
  useEffect(() => {
    let cancelled = false
    const body = bodyFont()
    const print = () => {
      const ctx = atlas.canvas.getContext('2d')
      if (cancelled || !ctx) return
      panels.forEach((panel, index) => {
        const tile = missionAtlasTile(grid, index)
        drawFace(ctx, panel, tile.x, tile.y, grid, body)
      })
      atlas.texture.needsUpdate = true
      invalidate()
    }
    // Pictures arrive later: one more print when all of them are in (or failed).
    const urls = new Set(panels.flatMap(panel => [panel.mission.pictureUrl, panel.galleryPerson?.portrait])
      .filter((url): url is string => Boolean(url) && !pictureCache.has(url as string)))
    if (urls.size) void Promise.all([...urls].map(loadPicture)).then(print)
    const fonts = document.fonts
    const wanted = [`500 32px ${body}`, `700 32px ${FONT_DISPLAY}`]
    let ready = true
    try { ready = !fonts?.check || wanted.every(font => fonts.check(font)) } catch { /* unknown family: print with what there is */ }
    print()
    // Printed before the page's fonts were in: once more when they are (one upload otherwise).
    if (!ready && fonts?.load) {
      Promise.all(wanted.map(font => fonts.load(font))).then(print).catch(() => {})
    }
    return () => { cancelled = true }
  }, [atlas, grid, panels, invalidate])

  const geometry = useMemo(() => faceGeometry(panels, grid), [panels, grid])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={atlas.material} raycast={NO_RAYCAST} />
}

// ─── the frames: one instanced mesh ─────────────────────────────────────────

function WallFrames({ panels, fading = false }: { panels: WallPanel[]; fading?: boolean }) {
  const frames = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = frames.current
    if (!mesh) return
    const matrix = new THREE.Matrix4()
    const lift = new THREE.Matrix4().makeTranslation(0, FRAME_CENTER_Y, 0)
    panels.forEach((panel, index) => mesh.setMatrixAt(index, panelMatrix(panel, matrix).multiply(lift)))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [panels])
  return (
    <instancedMesh key={panels.length} ref={frames} args={[undefined, undefined, panels.length]} raycast={NO_RAYCAST}>
      <boxGeometry args={[MISSION_FACE.width + MISSION_PANEL.border * 2, FRAME_HEIGHT, MISSION_PANEL.depth]} />
      <meshStandardMaterial color={FRAME_COLOR} roughness={0.45} metalness={0.55} transparent={fading} depthWrite={!fading} />
    </instancedMesh>
  )
}

// ─── the titles, spelled out in 3D letters: one merged mesh per look ────────

type BoardFontData = { glyphs: Record<string, { ha: number }>; resolution: number }

function titleGeometry(font: Font, title: string, gallery: boolean): THREE.BufferGeometry | null {
  const data = font.data as unknown as BoardFontData
  const known = title
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .split('')
    .filter(ch => ch === ' ' || data.glyphs[ch])
    .join('')
  const scale = TITLE_SIZE / data.resolution
  const measure = (text: string) => [...text].reduce((sum, ch) => sum + (data.glyphs[ch]?.ha ?? data.glyphs['?']?.ha ?? 0), 0) * scale
  const atDefaultSize = gallery
    ? galleryTitleLines(title, GALLERY_FRAME_WIDTH, measure)
    : wrapByWidth(known, TITLE_MAX_WIDTH, 2, text => measure(text.replace(/\u2026/g, '...'))).map(line => line.replace(/\u2026/g, '...'))
  const fit = gallery && atDefaultSize.length > 3 ? Math.sqrt(3 / atDefaultSize.length) : 1
  const lines = fit < 1 ? galleryTitleLines(title, GALLERY_FRAME_WIDTH, line => measure(line) * fit) : atDefaultSize
  const zoom = gallery ? Math.min(fit, GALLERY_TITLE_MAX_HEIGHT / (TITLE_SIZE + TITLE_LINE * (Math.max(1, lines.length) - 1))) : 1
  const parts: THREE.BufferGeometry[] = []
  lines.forEach((line, index) => {
    const geometry = new TextGeometry(line, { font, size: TITLE_SIZE, height: TITLE_DEPTH, curveSegments: 3, bevelEnabled: false })
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    if (!box || !Number.isFinite(box.max.x)) {
      geometry.dispose()
      return
    }
    // Centred; the last line's baseline at y = 0, earlier lines above it.
    geometry.translate(-(box.min.x + box.max.x) / 2, (lines.length - 1 - index) * TITLE_LINE, -TITLE_DEPTH / 2)
    if (gallery) {
      const width = box.max.x - box.min.x
      geometry.scale(Math.min(zoom, GALLERY_FRAME_WIDTH / width), zoom, zoom)
      const face = new THREE.Color('#fff0cc')
      const side = new THREE.Color('#63503d')
      const colors = new Float32Array(geometry.attributes.position.count * 3)
      // TextGeometry's material group 0 holds the faces. Group 1 holds the extruded edges.
      for (const group of geometry.groups) {
        const color = group.materialIndex === 0 ? face : side
        for (let vertex = group.start; vertex < group.start + group.count; vertex++) color.toArray(colors, vertex * 3)
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    }
    parts.push(geometry)
  })
  if (!parts.length) return null
  if (parts.length === 1) return parts[0]
  const merged = mergeGeometries(parts)
  parts.forEach(part => part.dispose())
  return merged
}

/** Every title of one look (open or done), in world space, as one geometry. */
function mergedTitles(font: Font, panels: WallPanel[], gallery: boolean): THREE.BufferGeometry | null {
  const matrix = new THREE.Matrix4()
  const lift = new THREE.Matrix4().makeTranslation(0, MISSION_PANEL.bottomY + FRAME_HEIGHT + 0.09, 0)
  const parts: THREE.BufferGeometry[] = []
  for (const panel of panels) {
    const geometry = titleGeometry(font, panel.mission.title, gallery)
    if (geometry) parts.push(geometry.applyMatrix4(panelMatrix(panel, matrix).multiply(lift)))
  }
  if (!parts.length) return null
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts)
  if (merged !== parts[0]) parts.forEach(part => part.dispose())
  merged?.computeBoundingSphere()
  return merged
}

type WallTitlesProps = { panels: WallPanel[]; dimmed: boolean; fading?: boolean; gallery?: boolean }

/** A font that does not arrive leaves the frames without their titles until it does; the wall itself stands. */
const WallTitles = (props: WallTitlesProps) => <LettersNet font={TITLE_FONTS} retries={wallFontRetries}><WallTitleLetters {...props} /></LettersNet>

function WallTitleLetters({ panels, dimmed, fading = false, gallery = false }: WallTitlesProps) {
  const [base, fallback] = useLoader(FontLoader, [TITLE_FONT, TITLE_FALLBACK_FONT])
  const font = useMemo(() => {
    if (!gallery) return base
    const baseData = base.data as unknown as BoardFontData
    const fallbackData = fallback.data as unknown as BoardFontData
    return new FontLoader().parse({ ...baseData, glyphs: { ...galleryArrowGlyphs, ...fallbackData.glyphs, ...baseData.glyphs } })
  }, [base, fallback, gallery])
  const geometry = useMemo(() => mergedTitles(font, panels.filter(panel => panel.dimmed === dimmed), gallery), [font, panels, dimmed, gallery])
  useEffect(() => () => geometry?.dispose(), [geometry])
  if (!geometry) return null
  return (
    <mesh geometry={geometry} raycast={NO_RAYCAST}>
      {gallery
        ? <meshBasicMaterial vertexColors toneMapped={false} transparent={fading} depthWrite={!fading} />
        : dimmed
        ? <meshStandardMaterial color="#64748b" roughness={0.7} metalness={0.1} />
        : <meshStandardMaterial color="#f8fafc" emissive="#e2e8f0" emissiveIntensity={0.45} roughness={0.4} metalness={0.15} transparent={fading} depthWrite={!fading} />}
    </mesh>
  )
}

/** A rim of light around the panel within reach: one mesh for the whole wall, only while near one. */
function NearbyGlow({ panels }: { panels: WallPanel[] }) {
  const nearby = useSyncExternalStore(subscribeMissions, () => getMissionState().nearby, () => null)
  const panel = nearby ? panels.find(item => item.file === nearby) : null
  if (!panel) return null
  return (
    <group position={[panel.ground[0], panel.ground[1] + panel.lift, panel.ground[2]]} rotation-y={panel.rotationY} scale={panel.scale}>
      <mesh position={[0, FRAME_CENTER_Y, 0]} raycast={NO_RAYCAST}>
        <boxGeometry args={[MISSION_FACE.width + MISSION_PANEL.border * 2 + 0.07, FRAME_HEIGHT + 0.07, MISSION_PANEL.depth * 0.6]} />
        <meshBasicMaterial color={MISSION_COLUMN_COLOR[panel.mission.column]} toneMapped={false} />
      </mesh>
    </group>
  )
}

// ─── the wall ───────────────────────────────────────────────────────────────

export function VillageMissionWall({ roster, placements, origin }: {
  roster: VillageRosterAgent[]
  placements: Map<string, VillageStationPlacement>
  origin: VillageOrigin
}) {
  const missions = useSyncExternalStore(subscribeMissions, () => getMissionState().missions, () => getMissionState().missions)
  const terrainHeights = useOasisStore(s => s.terrainHeights)

  const panels = useMemo<WallPanel[]>(() => {
    if (!missions.length) return []
    const anorak = roster.find(agent => /anorak/i.test(agent.name))
    const desk = anorak ? placements.get(anorak.id) : null
    const layout = layoutMissionWall(missions, {
      center: plazaCenter({ origin }),
      anchor: desk ? { x: desk.position[0], z: desk.position[2] } : null,
      fallbackYaw: origin.yaw,
      desks: [...placements.values()].map(station => ({ x: station.position[0], z: station.position[2] })),
    })
    const byFile = new Map(missions.map(mission => [mission.file, mission]))
    const top = Math.max(0, ...missions.map(mission => mission.priority || 0))
    return layout.flatMap(item => {
      const mission = byFile.get(item.file)
      if (!mission) return []
      const ground: Vec3 = [item.position[0], sampleTerrainHeightAt(terrainHeights, item.position[0], item.position[2]), item.position[2]]
      return [{ ...item, mission, ground, scale: missionPanelScale(mission.priority, top) }]
    })
  }, [missions, roster, placements, origin, terrainHeights])

  useLayoutEffect(() => {
    const map = new Map<string, MissionPanelPlacement>()
    for (const panel of panels) map.set(panel.file, { position: panel.ground, rotationY: panel.rotationY })
    setMissionPanels(map)
  }, [panels])
  useEffect(() => () => setMissionPanels(new Map()), [])

  if (!panels.length) return null
  return (
    <group name="oasis-village-missions">
      {/* Today's time toward the vow, big, over the middle of the first arc. */}
      <WorkVowClock3D position={panels[0].ground} rotationY={panels[0].rotationY} />
      <WallFrames panels={panels} />
      <WallFaces panels={panels} />
      <NearbyGlow panels={panels} />
      <Suspense fallback={null}>
        <WallTitles panels={panels} dimmed={false} />
        <WallTitles panels={panels} dimmed />
      </Suspense>
    </group>
  )
}

const GALLERY_ARCHES = [13, 3, -7, -17, -27]

type GallerySignProps = { text: string; position: Vec3; size: number; color: string }

function GallerySign(props: GallerySignProps) {
  return <LettersNet font={TITLE_FONT} retries={wallFontRetries} plain={<PlainLetters {...props} />}><GallerySignLetters {...props} /></LettersNet>
}

function GallerySignLetters({ text, position, size, color }: GallerySignProps) {
  const font = useLoader(FontLoader, TITLE_FONT)
  const geometry = useMemo(() => new TextGeometry(text, { font, size, height: 0.035, curveSegments: 3 }).center(), [font, size, text])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} position={position} raycast={NO_RAYCAST}>
      <meshBasicMaterial color={color} />
    </mesh>
  )
}

function GalleryPageButton({ side, onClick }: { side: -1 | 1; onClick: () => void }) {
  return (
    <group position={[side * 2.15, 1.65, 15.5]}>
      <mesh onClick={event => { event.stopPropagation(); onClick() }}>
        <boxGeometry args={[2, 0.53, 0.14]} />
        <meshStandardMaterial color="#614631" roughness={0.45} metalness={0.45} />
      </mesh>
      <GallerySign text={side < 0 ? 'Previous' : 'Next'} position={[0, 0, 0.11]} size={0.2} color="#ffe5ae" />
    </group>
  )
}

function GalleryArches({ ground }: { ground: number[] }) {
  const arches = useRef<THREE.InstancedMesh>(null)
  const columns = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const archMesh = arches.current
    const columnMesh = columns.current
    if (!archMesh || !columnMesh) return
    const matrix = new THREE.Matrix4()
    GALLERY_ARCHES.forEach((z, i) => {
      archMesh.setMatrixAt(i, matrix.makeScale(1, 0.52, 1).setPosition(0, ground[i] + 4, z))
      columnMesh.setMatrixAt(i * 2, matrix.makeTranslation(-8, ground[i] + 2, z))
      columnMesh.setMatrixAt(i * 2 + 1, matrix.makeTranslation(8, ground[i] + 2, z))
    })
    archMesh.instanceMatrix.needsUpdate = true
    columnMesh.instanceMatrix.needsUpdate = true
    archMesh.computeBoundingSphere()
    columnMesh.computeBoundingSphere()
  }, [ground])
  return <>
    <instancedMesh ref={arches} args={[undefined, undefined, GALLERY_ARCHES.length]} raycast={NO_RAYCAST}>
      <torusGeometry args={[8, 0.26, 8, 32, Math.PI]} />
      <meshStandardMaterial color="#796344" roughness={0.76} />
    </instancedMesh>
    <instancedMesh ref={columns} args={[undefined, undefined, GALLERY_ARCHES.length * 2]} raycast={NO_RAYCAST}>
      <cylinderGeometry args={[0.26, 0.42, 4, 12]} />
      <meshStandardMaterial color="#3c4656" roughness={0.88} />
    </instancedMesh>
  </>
}

function GalleryFrameFocus({ frames, detailId, setDetailId, renderDetail }: {
  frames: GalleryFrame[]
  detailId: string | null
  setDetailId: (id: string | null) => void
  renderDetail: (id: string, close: () => void) => ReactNode
}) {
  const { camera, gl } = useThree()
  const panelPortal = useMemo(() => typeof document === 'undefined' ? undefined : { current: document.body }, [])
  const focus = useRef<{
    frame: GalleryFrame
    savedPosition: THREE.Vector3
    savedRotation: THREE.Quaternion
    fromPosition: THREE.Vector3
    fromRotation: THREE.Quaternion
    goal: THREE.Vector3
    rotation: THREE.Quaternion
    elapsed: number
  } | null>(null)

  const close = useCallback(() => {
    const active = focus.current
    if (!active) return
    focus.current = null
    setDetailId(null)
    camera.position.copy(active.savedPosition)
    camera.quaternion.copy(active.savedRotation)
    camera.updateMatrixWorld()
    const input = useInputManager.getState()
    if (input._uiLayerStack.includes(GALLERY_FOCUS_LAYER)) input.popUILayer(GALLERY_FOCUS_LAYER)
  }, [camera, setDetailId])

  const aim = useCallback((frame: GalleryFrame) => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    const distance = Math.max(DETAIL_HEIGHT, DETAIL_WIDTH / camera.aspect) * frame.scale / (2 * halfHeight * 0.76) + DETAIL_OFFSET
    const [x, y, z] = frame.center
    const fromPosition = camera.position.clone()
    const fromRotation = camera.quaternion.clone()
    focus.current = {
      frame, fromPosition, fromRotation,
      savedPosition: focus.current?.savedPosition ?? fromPosition,
      savedRotation: focus.current?.savedRotation ?? fromRotation,
      goal: new THREE.Vector3(x + Math.sin(frame.rotationY) * distance, y, z + Math.cos(frame.rotationY) * distance),
      rotation: new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, frame.rotationY), elapsed: 0,
    }
  }, [camera])

  const open = useCallback((frame: GalleryFrame) => {
    const input = useInputManager.getState()
    if (focus.current || !input.can().enterFocuses || input.hasActiveUILayer() || gl.xr.isPresenting || getPlayerCinematic()) return false
    aim(frame)
    if (!focus.current) return false
    input.pushUILayer(GALLERY_FOCUS_LAYER)
    return true
  }, [aim, gl])

  useFrame((_, delta) => {
    const active = focus.current
    if (!active || active.elapsed >= 0.45) return
    active.elapsed += delta
    const t = 1 - (1 - Math.min(1, active.elapsed / 0.45)) ** 3
    camera.position.lerpVectors(active.fromPosition, active.goal, t)
    camera.quaternion.slerpQuaternions(active.fromRotation, active.rotation, t)
    camera.updateMatrixWorld()
    if (t === 1) setDetailId(active.frame.file)
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
        || (event.code !== 'Escape' && isTypingTarget(event.target))) return
      const focusKey = matchesControl(event.code, 'focus')
      if (focus.current && (focusKey || event.code === 'Escape')) {
        if (useInputManager.getState()._uiLayerStack.at(-1) !== GALLERY_FOCUS_LAYER) return
        if (event.code !== 'Escape' || !cancelMissionEditing()) close()
      }
      else if (focusKey && !focus.current) {
        const eye = camera.getWorldPosition(new THREE.Vector3()).toArray()
        const look = camera.getWorldDirection(new THREE.Vector3()).toArray()
        const input = useInputManager.getState()
        const actor = input.inputState === 'third-person' ? getPlayerAvatarPose()?.position : eye
        const frame = actor && galleryFrameUnderLook(frames, eye, look, actor)
        if (!frame || !open(frame)) return
      } else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [camera, close, frames, open])

  useEffect(() => {
    const active = focus.current
    if (!active) return
    const frame = frames.find(candidate => candidate.file === active.frame.file)
    if (!frame) close()
    else if (frame.scale !== active.frame.scale || frame.rotationY !== active.frame.rotationY
      || frame.center.some((value, index) => value !== active.frame.center[index])) aim(frame)
  }, [aim, close, frames])

  useEffect(() => {
    const unsubscribe = useInputManager.subscribe(state => {
      if (!state._uiLayerStack.includes(GALLERY_FOCUS_LAYER)) close()
    })
    gl.xr.addEventListener('sessionstart', close)
    window.addEventListener('oasis:open-mindcraft', close)
    return () => {
      unsubscribe()
      gl.xr.removeEventListener('sessionstart', close)
      window.removeEventListener('oasis:open-mindcraft', close)
      close()
    }
  }, [close, gl])

  const selected = frames.find(frame => frame.file === detailId)
  return <>
    {frames.map(frame => (
      <mesh key={frame.file} name={frame.file} position={frame.center} rotation={[0, frame.rotationY, 0]} scale={frame.scale}
        onDoubleClick={event => { if (open(frame)) event.stopPropagation() }}>
        <planeGeometry args={[GALLERY_FRAME_WIDTH, GALLERY_FRAME_HEIGHT]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    ))}
    {selected && <Html center position={selected.center} portal={panelPortal} zIndexRange={[2000, 2000]} style={{ pointerEvents: 'auto' }}>
      <section data-ui-panel="" data-mindcraft-gallery-detail={selected.file} className={`mc-scope ${galleryDetailStyles.panel}`}
        onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
        {renderDetail(selected.file, close)}
      </section>
    </Html>}
  </>
}

type GalleryWallPanel = WallPanel & Pick<GalleryPanel, 'lane'>

interface GalleryDeparture {
  panel: GalleryWallPanel
  startedAt: number
}

/** Only an exiting panel gets its own fading meshes. The resting wall stays batched. */
function DepartingGalleryPanel({ departure, onFinished }: { departure: GalleryDeparture; onFinished: (file: string) => void }) {
  const group = useRef<THREE.Group>(null)
  const panels = useMemo(() => [departure.panel], [departure.panel])
  const invalidate = useThree(state => state.invalidate)
  const fadingMatsRef = useRef<{ childCount: number; materials: THREE.Material[] }>({ childCount: -1, materials: [] })
  useFrame(() => {
    const body = group.current
    if (!body?.visible) return
    const pose = galleryDeparturePose((performance.now() - departure.startedAt) / 1000)
    body.position.y = pose.lift
    if (pose.opacity <= 0) {
      body.visible = false
      onFinished(departure.panel.file)
      return
    }
    const cache = fadingMatsRef.current
    if (cache.childCount !== body.children.length) {
      const materials: THREE.Material[] = []
      const seen = new Set<THREE.Material>()
      body.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.Material && !seen.has(child.material)) {
          seen.add(child.material)
          materials.push(child.material)
        }
      })
      cache.childCount = body.children.length
      cache.materials = materials
    }
    for (const material of cache.materials) {
      material.opacity = pose.opacity
    }
    invalidate()
  })
  return <group ref={group} name={`departing:${departure.panel.file}`}>
    <WallFrames panels={panels} fading />
    <WallFaces panels={panels} fading />
    <Suspense fallback={null}><WallTitles panels={panels} dimmed={false} fading gallery /></Suspense>
  </group>
}

/** A desktop gallery of the real Carbon and Silicon missions, using the existing pooled wall faces. */
export function MindcraftGallery() {
  const [data, setData] = useState<GalleryMissionLists | null>(null)
  const [requestedPage, setPage] = useState(0)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [departureView, setDepartureView] = useState<{ remaining: GalleryWallPanel[]; leaving: GalleryDeparture[] } | null>(null)
  const lastView = useRef<{ data: typeof data; page: number; panels: GalleryWallPanel[] } | null>(null)
  const refreshAfterSave = useRef<() => void>(() => {})
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const archGround = useMemo(() => GALLERY_ARCHES.map(z => sampleTerrainHeightAt(terrainHeights, 0, z)), [terrainHeights])
  useEffect(() => {
    const watcher = watchGalleryMissions(NOW_CHANGED, setData)
    refreshAfterSave.current = watcher.refreshAfterSave
    return () => {
      refreshAfterSave.current = () => {}
      watcher.dispose()
    }
  }, [])
  const rosterKey = useOasisStore(s => s.agentEngine.order.flatMap(id => {
    const agent = s.agentEngine.agents[id]
    return agent ? [[id, agent.name, villageAgentKey(agent)].join('\u0001')] : []
  }).join('\u0002'))
  const identity = useSyncExternalStore(subscribeVillageIdentity, getVillageIdentity, () => null)
  const ownerAvatar = useOasisStore(s => s.avatar3dUrl)
  const portraits = useMemo(() => {
    const roster = rosterKey ? rosterKey.split('\u0002').map(entry => {
      const [id, name, key] = entry.split('\u0001')
      return { id, name, key }
    }) : []
    const names = roster.map(agent => agent.name)
    return (panel: GalleryPanel): NonNullable<GalleryWallPanel['galleryPerson']> => {
      const carbon = panel.lane === 'carbon'
      const assignee = carbon ? '' : primaryMissionAgent(panel.mission.who, names)
      const name = carbon ? panel.asker : assignee === 'Unassigned' ? panel.mission.who.trim() : assignee
      const agent = carbon
        ? resolveAsker(name, roster).agent
        : roster.find(entry => entry.name.toLowerCase() === name.toLowerCase())
      const avatar = carbon && /^owner$/i.test(name)
        ? ownerAvatar
        : agent && (identity?.agents[agent.key]?.skin || getVillageAvatar(agent.id))
      return { name, portrait: agentAvatarLabel(avatar || null).thumb, label: carbon ? 'Asked by' : 'Assigned to' }
    }
  }, [rosterKey, identity, ownerAvatar])
  const layout = useMemo(() => layoutMindcraftGallery(data?.carbon || [], data?.silicon || [], requestedPage), [data, requestedPage])
  const panels = useMemo<GalleryWallPanel[]>(() => layout.panels.map(panel => {
    const [x, , z] = panel.position
    return {
      ...panel,
      ground: [x, sampleTerrainHeightAt(terrainHeights, x, z), z],
      galleryPerson: portraits(panel),
    }
  }), [layout, terrainHeights, portraits])
  const visiblePanels = departureView?.remaining ?? panels
  useLayoutEffect(() => {
    const previous = lastView.current
    lastView.current = { data, page: requestedPage, panels: visiblePanels }
    if (!data || !previous?.data || previous.data === data || previous.page !== requestedPage) return
    const departing = galleryDepartingFrames(previous.panels, data.carbon, data.silicon)
    if (!departing.size) return
    const startedAt = performance.now()
    const leaving = previous.panels.filter(panel => departing.has(panel.file)).map(panel => ({ panel, startedAt }))
    // Keep the remaining slots in place until the exiting frames are gone.
    setDepartureView(current => ({
      remaining: previous.panels.filter(panel => !departing.has(panel.file)),
      leaving: [...(current?.leaving ?? []), ...leaving],
    }))
  }, [data, requestedPage, visiblePanels])
  const finishDeparture = useCallback((file: string) => {
    setDepartureView(current => {
      if (!current) return null
      const leaving = current.leaving.filter(departure => departure.panel.file !== file)
      return leaving.length ? { ...current, leaving } : null
    })
  }, [])
  const goToPage = (page: number) => {
    setDepartureView(null)
    setPage(page)
  }
  const frames = useMemo<GalleryFrame[]>(() => visiblePanels.map(panel => ({
    file: panel.file, rotationY: panel.rotationY, scale: panel.scale,
    center: [panel.ground[0] + Math.sin(panel.rotationY) * FACE_Z * panel.scale,
      panel.ground[1] + panel.lift + FRAME_CENTER_Y * panel.scale,
      panel.ground[2] + Math.cos(panel.rotationY) * FACE_Z * panel.scale],
  })), [visiblePanels])
  const titledPanels = useMemo(() => detailId ? visiblePanels.filter(panel => panel.file !== detailId) : visiblePanels, [detailId, visiblePanels])
  const renderDetail = (id: string, close: () => void) => {
    const panel = visiblePanels.find(candidate => candidate.file === id)
    if (!data || !panel) return null
    const file = panel.mission.file
    const onSaved = () => refreshAfterSave.current()
    if (panel.lane === 'carbon') {
      const mission = data.carbon.find(candidate => candidate.file === file)
      return mission && <div key={id} className="flex h-full min-h-0 flex-col gap-2.5">
        {mission.pictureUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mission.pictureUrl} alt="" className={galleryDetailStyles.cover} />
        )}
        <CarbonMissionView mission={mission} embedded onBack={close}
          onAnswered={() => { close(); nowChanged() }}
          onSent={nowChanged}
          onMission={next => setData(current => current && ({ ...current, carbon: applySavedCarbonScore(current.carbon, mission.markdown, next) }))} />
      </div>
    }
    const mission = data.silicon.find(candidate => candidate.file === file)
    return mission && <MissionSheet key={id} mission={mission} mode="full" embedded={{ onClose: close, onSaved }} />
  }
  return (
    <group name="mindcraft-gallery">
      <GalleryArches ground={archGround} />
      {visiblePanels.length > 0 && <><WallFrames panels={visiblePanels} /><WallFaces panels={visiblePanels} /></>}
      {departureView?.leaving.map(departure => (
        <DepartingGalleryPanel key={departure.panel.file} departure={departure} onFinished={finishDeparture} />
      ))}
      <GalleryFrameFocus frames={frames} detailId={detailId} setDetailId={setDetailId} renderDetail={renderDetail} />
      <Suspense fallback={null}>
        <GallerySign text="Mindcraft" position={[0, 6.1, 13]} size={1.15} color="#ffe3a3" />
        <GallerySign text="Carbon" position={[-5, 5.25, 13]} size={0.36} color="#fcd68c" />
        <GallerySign text="Silicon" position={[5, 5.25, 13]} size={0.36} color="#b9dfff" />
        {data && <>
          <GallerySign text={`${layout.completed} completed`} position={[0, 4.6, 13]} size={0.29} color="#b9dfff" />
          {layout.pages > 1 && <GallerySign text={`${layout.page + 1} / ${layout.pages}`} position={[0, 1.65, 15.5]} size={0.22} color="#fff5da" />}
          {layout.page > 0 && <GalleryPageButton side={-1} onClick={() => goToPage(layout.page - 1)} />}
          {layout.page + 1 < layout.pages && <GalleryPageButton side={1} onClick={() => goToPage(layout.page + 1)} />}
        </>}
        {titledPanels.length > 0 && <WallTitles panels={titledPanels} dimmed={false} gallery />}
      </Suspense>
    </group>
  )
}
