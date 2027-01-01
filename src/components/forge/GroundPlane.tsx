// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// GROUND PLANE — The living earth beneath every Forge world
// ─═̷─═̷─🌍─═̷─═̷─ Tile-based painting + PBR textures from Poly Haven ─═̷─═̷─🌍─═̷─═̷─
//
// Architecture:
//   Base layer: full 100x100m plane with default preset texture (or void)
//   Painted tiles: one InstancedMesh per unique preset (batched rendering)
//   Paint mode: grid overlay + click plane + brush preview
//
// Each tile = 1m x 1m. World bounds: -50 to +49 on X/Z axes.
// Sparse storage: only painted tiles exist in state.
//
// ░▒▓ TEXTURE SHARING PROTOCOL ▓▒░
// Tile textures are loaded ONCE and shared (not cloned). Repeat is (1,1) for
// all tile instances. BaseGround needs different repeat, so it clones + sets
// needsUpdate=true to force GPU re-upload.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'
import { playSoundMoment } from '@/lib/sound-moments'

import { useMemo, useEffect, useLayoutEffect, useState, useCallback, useRef, useContext } from 'react'
import { showNotice } from './GlobalNotice'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { type GroundPreset, GROUND_PRESETS, getTextureUrls } from '../../lib/forge/ground-textures'
import {
  TERRAIN_GRID_SEGMENTS,
  hasTerrainRelief,
  normalizeTerrainHeights,
  sampleTerrainHeightAt,
  terrainVertexIndex,
} from '../../lib/forge/terrain-brush'
import { useOasisStore } from '../../store/oasisStore'
import { brushFollowsCursor } from '../../lib/cursor-aim'
import { DragContext } from '../scene-lib/contexts'
import { useGraphicsPrefs } from '../../lib/use-graphics-prefs'
import { GroundFade, setNextGroundFadeOrigin } from './GroundFade'
import { getSkyTransitionStyle } from './SkyTransition'
import { SUN_SHADOW_DIM_UNIFORM } from '../../lib/forge/sun-shadow'
import { sunShadowDimUniform } from './SunShadows'
import type { GroundSharpness } from '../../lib/graphics-prefs'
import { GROUND_DETAIL_MAP_FRAGMENT, GROUND_DETAIL_STRENGTH, groundAnisotropy, groundDetailScale } from '../../lib/forge/ground-sharpness'
import { groundRepeatForSpan } from '../../lib/forge/ground-span'
import { bindHorizonGround, HORIZON_FRAGMENT, HORIZON_UNIFORMS, HORIZON_VARYING, HORIZON_VERTEX, horizonUniformValues, type HorizonGround } from '../../lib/forge/horizon-ground'
import { buildPaintedGroundArrays, fullGroundPictureMetres, groundPresetIdWithScale, paintedPictureMetres, parseGroundCellValue } from '../../lib/forge/painted-ground'

const GROUND_SIZE = 100
const TILE_SIZE = 1
const HALF_GROUND_SIZE = GROUND_SIZE / 2
const TILE_RELIEF_OFFSET = 0.012
/** Where the base ground is drawn (see BaseGround's comment at its mesh). */
export const GROUND_PLANE_Y = -0.004
// Max tiles per preset group — covers full 100×100 world (10,000 tiles)
const MAX_TILES_PER_GROUP = 10000
const DEFAULT_CUSTOM_FULL_GROUND_REPEAT = 24

// ░▒▓ THE GROUND'S EDGE ▓▒░ Paint and height live on the 100 x 100 m grid around the centre (the owner, 1 Dec: "is it the
// case that we cannot place anything if it's not in the 100 by 100 grid?" Objects can go anywhere; only the ground
// stops). Beyond it a stroke does nothing (it used to vanish silently, or with the crosshair raise the edge row) and
// a plain line says why, at most every few seconds.
export function beyondGroundEdge(x: number, z: number): boolean {
  return !(x >= -HALF_GROUND_SIZE && x < HALF_GROUND_SIZE && z >= -HALF_GROUND_SIZE && z < HALF_GROUND_SIZE)
}
let lastEdgeNoticeAt = 0
function sayGroundEdge(): void {
  const now = Date.now()
  if (now - lastEdgeNoticeAt < 4000) return
  lastEdgeNoticeAt = now
  showNotice('The ground ends at the gold line: paint and height reach 50 m from the centre. Objects can go anywhere.', 'info', { hint: true })
}

function textureUrlsForPreset(preset: GroundPreset): { diffuse: string } | null {
  if (preset.customTextureUrl) return { diffuse: preset.customTextureUrl }
  if (preset.assetName) return getTextureUrls(preset.assetName)
  return null
}

/** Repeats over the 100 m ground: 100 / metres per picture (a full paint's scale, or the texture's own for old worlds). */
function fullGroundRepeatForPreset(preset: GroundPreset, scale: number | null = null): number {
  return GROUND_SIZE / fullGroundPictureMetres(preset, scale)
}

function clampGridIndex(value: number): number {
  return Math.max(0, Math.min(TERRAIN_GRID_SEGMENTS, value))
}

function pushUpwardQuad(indices: number[], a: number, b: number, c: number, d: number) {
  indices.push(a, c, b, a, d, c)
}

function buildReliefGroundGeometry(heights: number[]): THREE.BufferGeometry {
  const normalized = normalizeTerrainHeights(heights)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let iz = 0; iz <= TERRAIN_GRID_SEGMENTS; iz++) {
    for (let ix = 0; ix <= TERRAIN_GRID_SEGMENTS; ix++) {
      const height = normalized[terrainVertexIndex(ix, iz)] || 0
      positions.push(ix - HALF_GROUND_SIZE, height, iz - HALF_GROUND_SIZE)
      // As the flat plane maps them (V runs against z), so painted ground lines up on relief too.
      uvs.push(ix / TERRAIN_GRID_SEGMENTS, 1 - iz / TERRAIN_GRID_SEGMENTS)
    }
  }

  for (let iz = 0; iz < TERRAIN_GRID_SEGMENTS; iz++) {
    for (let ix = 0; ix < TERRAIN_GRID_SEGMENTS; ix++) {
      const a = terrainVertexIndex(ix, iz)
      const b = terrainVertexIndex(ix + 1, iz)
      const d = terrainVertexIndex(ix, iz + 1)
      const c = terrainVertexIndex(ix + 1, iz + 1)
      pushUpwardQuad(indices, a, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}


// ░▒▓ PLACEHOLDER TEXTURE — 1x1 grey pixel, lazy-initialized (SSR-safe) ▓▒░
// Forces GPU shader to compile WITH texture sampler from the start.
// Without this, InstancedMesh material compiled with map=null gets a shader
// WITHOUT a texture sampler. When the real texture arrives, needsUpdate=true
// triggers recompilation, but InstancedMesh shader recompilation is unreliable
// in Three.js — the sampler slot stays empty → white tiles forever.
let _placeholderTex: THREE.Texture | null = null
function getPlaceholderTexture(): THREE.Texture {
  if (!_placeholderTex) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#888888'
    ctx.fillRect(0, 0, 1, 1)
    _placeholderTex = new THREE.CanvasTexture(canvas)
    _placeholderTex.colorSpace = THREE.SRGBColorSpace
  }
  return _placeholderTex
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEXTURE CACHE — Load once from Poly Haven CDN, share everywhere
// ═══════════════════════════════════════════════════════════════════════════════

const textureCache = new Map<string, THREE.Texture>()
/** URLs that permanently failed after all retries — don't keep hammering */
const failedUrls = new Set<string>()

const MAX_RETRIES = 3
const RETRY_DELAY_MS = 800 // doubles each attempt: 800 → 1600 → 3200

function loadTextureOnce(url: string): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(url, resolve, undefined, () => resolve(null))
  })
}

async function loadCachedTexture(url: string, colorSpace: THREE.ColorSpace): Promise<THREE.Texture | null> {
  const cached = textureCache.get(url)
  if (cached) return cached
  if (failedUrls.has(url)) return null

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS * Math.pow(2, attempt - 1)))
    }
    const tex = await loadTextureOnce(url)
    if (tex) {
      tex.colorSpace = colorSpace
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      textureCache.set(url, tex)
      return tex
    }
  }
  // All retries exhausted — mark as permanently failed
  console.warn(`[GroundTexture] Failed after ${MAX_RETRIES} attempts: ${url}`)
  failedUrls.add(url)
  return null
}

// ░▒▓ SHARPNESS (Config → Graphics → Ground sharpness, src/lib/forge/ground-sharpness.ts) ▓▒░

/** Sets the texture's anisotropy for the chosen sharpness (a change makes three re-send its sampler settings). */
function applyGroundAnisotropy(texture: THREE.Texture, gl: THREE.WebGLRenderer, sharpness: GroundSharpness): void {
  const wanted = groundAnisotropy(sharpness, gl.capabilities.getMaxAnisotropy())
  if (texture.anisotropy === wanted) return
  texture.anisotropy = wanted
  texture.needsUpdate = true
}

/**
 * The base ground's detail layer: patches the material's shader once and returns the uniform to
 * drive (1: no detail layer, the look from before).
 */
function useGroundDetail(
  matRef: React.RefObject<THREE.MeshStandardMaterial>,
  sharpness: GroundSharpness,
  horizon: ReturnType<typeof horizonUniformValues> | null = null,
): void {
  const uniforms = useMemo(() => ({ uGroundDetail: { value: 1 }, uGroundDetailStrength: { value: GROUND_DETAIL_STRENGTH } }), [])
  useEffect(() => {
    const material = matRef.current
    if (!material) return
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uGroundDetail = uniforms.uGroundDetail
      shader.uniforms.uGroundDetailStrength = uniforms.uGroundDetailStrength
      shader.uniforms[SUN_SHADOW_DIM_UNIFORM] = sunShadowDimUniform // Shadows → Strength
      const fragmentCommon = horizon
        ? `#include <common>\nuniform float uGroundDetail;\nuniform float uGroundDetailStrength;\n${HORIZON_VARYING}\n${HORIZON_UNIFORMS}`
        : '#include <common>\nuniform float uGroundDetail;\nuniform float uGroundDetailStrength;'
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', fragmentCommon)
        .replace('#include <map_fragment>', GROUND_DETAIL_MAP_FRAGMENT)
      if (horizon) {
        shader.uniforms.uFade0 = horizon.uFade0
        shader.uniforms.uFade1 = horizon.uFade1
        shader.uniforms.uCamXZ = { value: horizon.uCamXZ }
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${HORIZON_VARYING}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${HORIZON_VERTEX}`)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${HORIZON_FRAGMENT}`)
      }
    }
    material.customProgramCacheKey = () => horizon ? 'oasis-ground-detail-horizon' : 'oasis-ground-detail'
    material.needsUpdate = true
  }, [matRef, uniforms, horizon])
  useEffect(() => {
    uniforms.uGroundDetail.value = groundDetailScale(sharpness)
  }, [uniforms, sharpness])
}


// ═══════════════════════════════════════════════════════════════════════════════
// BASE GROUND — The default texture, full 100x100m plane
// ░▒▓ Shows on unpainted tiles (skipped when preset = 'none') ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

/** Marks a ground mesh as part of VR's first frame (userData.oasisVrBootstrap; Perf, 5 Dec): VR visionary's staging keeps
 *  the ground, sky and panel in the first XR frame and brings the rest in over the next seconds. A callback ref, so the
 *  flag goes on the mesh's own userData once, never replacing it. */
const markVrBootstrap = (mesh: THREE.Mesh | null) => { if (mesh) mesh.userData.oasisVrBootstrap = true }

function useHorizonBinding(ground: HorizonGround | null): void {
  useLayoutEffect(() => {
    if (!ground) return
    bindHorizonGround(ground)
    return () => bindHorizonGround(null)
  }, [ground])
}

function BaseGround({ preset, scale = null, span = GROUND_SIZE, follow = false }: { preset: GroundPreset; scale?: number | null; span?: number; follow?: boolean }) {
  const gl = useThree(s => s.gl)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const groupRef = useRef<THREE.Group>(null)
  const mapRef = useRef<THREE.Texture | null>(null)
  const urls = useMemo(() => textureUrlsForPreset(preset), [preset.assetName, preset.customTextureUrl])
  const baseRepeat = fullGroundRepeatForPreset(preset, scale)
  const fitted = groundRepeatForSpan(baseRepeat, span, GROUND_SIZE)
  const tileRepeat = fitted.repeat
  const tileOffset = fitted.offset
  const horizon = useMemo(() => follow ? horizonUniformValues() : null, [follow])
  const binding = useMemo<HorizonGround | null>(() => {
    if (!horizon) return null
    return { group: null, map: mapRef, baseRepeat, span, camXZ: horizon.uCamXZ }
  }, [horizon, baseRepeat, span])
  useHorizonBinding(binding)
  useLayoutEffect(() => {
    if (binding && groupRef.current) binding.group = groupRef.current
  })
  const [diffuse, setDiffuse] = useState<THREE.Texture | null>(null)
  const { groundSharpness } = useGraphicsPrefs()
  useGroundDetail(matRef, groundSharpness, horizon)
  // The ground melts into the next one (GroundFade): the texture on screen, and the one fading out.
  const shownRef = useRef<{ tex: THREE.Texture | null; color: string; urlKey: string } | null>(null)
  const [fading, setFading] = useState<{ tex: THREE.Texture | null; color: string; key: number } | null>(null)
  const swapTo = useCallback((tex: THREE.Texture | null, urlKey: string) => {
    const previous = shownRef.current
    shownRef.current = { tex, color: preset.color, urlKey }
    const style = getSkyTransitionStyle()
    // Only a change of ground melts (not the first ground, nor a sharpness change of the same ground).
    // Its sound plays with it (the shipped 'ground-change' pick), also when the melt itself is off.
    if (previous && previous.urlKey !== urlKey) playSoundMoment('ground-change')
    if (previous && previous.urlKey !== urlKey && style !== 'off') {
      setFading(current => {
        if (current?.tex && current.tex !== previous.tex) current.tex.dispose()
        return { tex: previous.tex, color: previous.color, key: performance.now() }
      })
    } else if (previous?.tex && previous.tex !== tex) {
      previous.tex.dispose()
    }
    setDiffuse(tex)
  }, [preset.color])
  useEffect(() => () => { shownRef.current?.tex?.dispose() }, [])

  useEffect(() => {
    let cancelled = false
    const urlKey = urls ? urls.diffuse : `color:${preset.color}`

    if (!urls) {
      mapRef.current = null
      swapTo(null, urlKey)
      return () => { cancelled = true }
    }

    // BaseGround needs tiled repeat, so we clone + force GPU re-upload
    loadCachedTexture(urls.diffuse, THREE.SRGBColorSpace).then(tex => {
      if (!cancelled && tex) {
        const clone = tex.clone()
        clone.wrapS = clone.wrapT = THREE.RepeatWrapping
        clone.repeat.set(tileRepeat, tileRepeat)
        clone.offset.set(tileOffset, tileOffset)
        clone.anisotropy = groundAnisotropy(groundSharpness, gl.capabilities.getMaxAnisotropy())
        clone.needsUpdate = true
        // Force synchronous GPU upload BEFORE React re-render.
        // Without this, setDiffuse triggers render with map=clone + color=#ffffff,
        // but the texture isn't in VRAM yet → white frame for 1-3 draws.
        gl.initTexture(clone)
        mapRef.current = clone
        swapTo(clone, urlKey)
      }
    })

    // The clone is disposed when the next one replaces it (swapTo), after its melt.
    return () => { cancelled = true }
  }, [urls, tileRepeat, tileOffset, gl, groundSharpness, swapTo, preset.color])

  useEffect(() => {
    const mat = matRef.current
    if (!mat) return
    if (diffuse) {
      mat.map = diffuse
      mat.color.set('#ffffff')
    } else {
      mat.map = getPlaceholderTexture()
      mat.color.set(preset.color)
    }
    mat.needsUpdate = true
  }, [diffuse, preset.color])

  // 4 mm under zero, the height avatars, objects and the terrain stand at. It was 5 cm under since the first
  // commit, so every foot hovered 5 cm over the ground wherever no tile or sculpted terrain covers it (the owner,
  // 2026-11-17). Not exactly zero: tiles, rings and decals lie at +0.5 to +5 mm, and the polygon offset below
  // keeps the plane behind anything flat that is laid at zero itself.
  const plane = (
    <>
    <mesh ref={markVrBootstrap} rotation={[-Math.PI / 2, 0, 0]} position={[0, GROUND_PLANE_Y, 0]} receiveShadow>
      <planeGeometry args={[span, span]} />
      <meshStandardMaterial
        ref={matRef}
        color={preset.color}
        map={getPlaceholderTexture()}
        roughness={1}
        metalness={0}
        envMapIntensity={0.15}
        toneMapped
        side={THREE.DoubleSide}
        transparent={follow}
        depthWrite={!follow}
        polygonOffset
        polygonOffsetFactor={1}
        polygonOffsetUnits={1}
      />
    </mesh>
    {fading && (
      <GroundFade
        key={fading.key}
        texture={fading.tex}
        color={fading.color}
        size={span}
        y={GROUND_PLANE_Y}
        style={getSkyTransitionStyle() === 'glitch' ? 'glitch' : 'melt'}
        camXZ={horizon?.uCamXZ ?? null}
        onDone={() => setFading(current => {
          if (current && current.key === fading.key) { current.tex?.dispose(); return null }
          return current
        })}
      />
    )}
    </>
  )
  if (!follow) return plane
  return <group ref={groupRef}>{plane}</group>
}

// ═══════════════════════════════════════════════════════════════════════════════
// TILE GROUP RENDERER — InstancedMesh for all tiles of one preset
// ░▒▓ One draw call per texture group — 500 grass tiles = 1 draw call ▓▒░
//
// KEY DESIGN: Stable mount. We allocate MAX_TILES_PER_GROUP instances once,
// then update `mesh.count` + instance matrices when tiles change.
// Texture is loaded once and SHARED (not cloned) — repeat (1,1) is default.
// No remount on tile count change = no white flash, no texture reload.
// ═══════════════════════════════════════════════════════════════════════════════

// The sand texture embedded in the demo's Sun's Keyhole model. Only the raised
// mesh borrows it. Never set a ground preset or paint over the visitor's tiles.
const reliefSand: GroundPreset = {
  id: 'keyhole-sand', name: 'Sand', icon: '', color: '#d9ac77',
  assetName: '', customTextureUrl: '/ground/keyhole-sand.webp', tileRepeat: 16,
}

function ReliefGround({ preset, heights, scale = null }: { preset: GroundPreset; heights: number[]; scale?: number | null }) {
  const gl = useThree(s => s.gl)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const urls = useMemo(() => textureUrlsForPreset(preset), [preset.assetName, preset.customTextureUrl])
  const tileRepeat = fullGroundRepeatForPreset(preset, scale)
  const [diffuse, setDiffuse] = useState<THREE.Texture | null>(null)
  const { groundSharpness } = useGraphicsPrefs()
  useGroundDetail(matRef, groundSharpness)

  const sand = preset === reliefSand
  const geometry = useMemo(() => buildReliefGroundGeometry(heights), [heights])

  useEffect(() => () => geometry.dispose(), [geometry])

  useEffect(() => {
    let cancelled = false
    let activeClone: THREE.Texture | null = null

    if (!urls) {
      setDiffuse(null)
      return () => { cancelled = true }
    }

    loadCachedTexture(urls.diffuse, THREE.SRGBColorSpace).then(tex => {
      if (!cancelled && tex) {
        const clone = tex.clone()
        clone.repeat.set(tileRepeat, tileRepeat)
        clone.anisotropy = groundAnisotropy(groundSharpness, gl.capabilities.getMaxAnisotropy())
        clone.needsUpdate = true
        gl.initTexture(clone)
        activeClone = clone
        setDiffuse(clone)
      }
    })

    return () => { cancelled = true; activeClone?.dispose() }
  }, [urls, tileRepeat, gl, groundSharpness])

  useEffect(() => {
    const mat = matRef.current
    if (!mat) return
    if (diffuse) {
      mat.map = diffuse
      mat.color.set(sand ? '#e5b982' : '#ffffff')
    } else {
      mat.map = getPlaceholderTexture()
      mat.color.set(preset.color)
    }
    mat.needsUpdate = true
  }, [diffuse, preset.color, sand])

  return (
    <mesh ref={markVrBootstrap} geometry={geometry} receiveShadow>
      <meshStandardMaterial
        ref={matRef}
        color={preset.color}
        map={getPlaceholderTexture()}
        roughness={sand ? 1 : 0.95}
        metalness={0}
        envMapIntensity={sand ? 0.08 : 0.2}
        toneMapped
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAINTED GROUND — one mesh per (texture, scale): 1 m quads on the height map, world-anchored picture coordinates
// (lib/forge/painted-ground.ts). The one rule (the owner, 1 Dec): Texture scale is metres per picture for the brush and
// for full paint alike, so a painted patch continues a full ground of the same texture and scale seamlessly; it gets
// the full ground's detail layer and filtering; every metre follows a valley (a stretched cell used to lie flat).
// ═══════════════════════════════════════════════════════════════════════════════

function PaintedGroundRenderer({ preset, cells, pictureMetres, heights }: {
  preset: GroundPreset
  cells: Array<[number, number, number]>
  pictureMetres: number
  heights: number[] | null
}) {
  const gl = useThree(s => s.gl)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const { groundSharpness } = useGraphicsPrefs()
  useGroundDetail(matRef, groundSharpness)
  const url = preset.customTextureUrl || (preset.assetName ? getTextureUrls(preset.assetName).diffuse : null)
  const [diffuse, setDiffuse] = useState<THREE.Texture | null>(null)
  useEffect(() => {
    if (!url) { setDiffuse(null); return }
    let cancelled = false
    loadCachedTexture(url, THREE.SRGBColorSpace).then(tex => {
      if (cancelled || !tex) return
      applyGroundAnisotropy(tex, gl, groundSharpness)
      gl.initTexture(tex)
      setDiffuse(tex)
    })
    return () => { cancelled = true }
  }, [url, gl, groundSharpness])
  // Raised a little more over relief (the terrain mesh is coarser than the flat plane's depth range).
  const geometry = useMemo(() => {
    const { positions, uvs, indices } = buildPaintedGroundArrays(cells, heights, pictureMetres, heights ? TILE_RELIEF_OFFSET : 0.001)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    g.setIndex(indices)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }, [cells, heights, pictureMetres])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => {
    const mat = matRef.current
    if (!mat) return
    mat.map = diffuse || getPlaceholderTexture()
    mat.color.set(diffuse ? '#ffffff' : preset.color)
    mat.needsUpdate = true
  }, [diffuse, preset.color])

  return (
    <mesh ref={markVrBootstrap} geometry={geometry} receiveShadow>
      <meshStandardMaterial
        ref={matRef}
        color={preset.color}
        map={getPlaceholderTexture()}
        roughness={1}
        metalness={0}
        envMapIntensity={0.15}
        toneMapped
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  )
}



// PAINT GRID OVERLAY — Shows the 1m grid when in paint mode
function PaintGridOverlay() {
  const edge = useMemo(() => {
    const h = HALF_GROUND_SIZE
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-h, 0, -h), new THREE.Vector3(h, 0, -h), new THREE.Vector3(h, 0, h), new THREE.Vector3(-h, 0, h)])
    const line = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.9, toneMapped: false }))
    line.position.y = 0.06
    return line
  }, [])
  useEffect(() => () => { edge.geometry.dispose(); (edge.material as THREE.Material).dispose() }, [edge])
  return (
    <>
      <gridHelper
        args={[GROUND_SIZE, GROUND_SIZE, '#ffffff', '#ffffff']}
        position={[0, 0.005, 0]}
        material-transparent
        material-opacity={0.08}
      />
      {/* The ground's edge: paint and height stop here. */}
      <primitive object={edge} />
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// BRUSH PREVIEW — Shows which tiles will be painted on hover
// ═══════════════════════════════════════════════════════════════════════════════

function BrushPreview({
  position,
  size,
  color,
  shape = 'square',
}: {
  position: [number, number, number]
  size: number
  color: string
  shape?: 'square' | 'circle'
}) {
  const meshRef = useRef<THREE.Mesh>(null)

  useFrame((state) => {
    if (meshRef.current) {
      const mat = meshRef.current.material as THREE.MeshBasicMaterial
      mat.opacity = 0.15 + Math.sin(state.clock.elapsedTime * 3) * 0.05
    }
  })

  return (
    <mesh
      ref={meshRef}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[position[0], position[1], position[2]]}
    >
      {shape === 'circle' ? <circleGeometry args={[size, 48]} /> : <planeGeometry args={[size, size]} />}
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.2}
        depthWrite={false}
      />
    </mesh>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAINT OVERLAY — Invisible click plane that catches paint clicks
// ░▒▓ Handles: left-click paint, right-click erase, drag-paint ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

function PaintOverlay({ texturePaintActive, sculptActive }: { texturePaintActive: boolean; sculptActive: boolean }) {
  const paintGroundArea = useOasisStore(s => s.paintGroundArea)
  const eraseGroundTile = useOasisStore(s => s.eraseGroundTile)
  const paintBrushSize = useOasisStore(s => s.paintBrushSize)
  const paintBrushPresetId = useOasisStore(s => s.paintBrushPresetId)
  const groundTool = useOasisStore(s => s.groundTool)
  const groundErase = useOasisStore(s => s.groundErase)
  const setGroundPreset = useOasisStore(s => s.setGroundPreset)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const terrainBrushRadius = useOasisStore(s => s.terrainBrushRadius)
  const terrainBrushDirection = useOasisStore(s => s.terrainBrushDirection)
  const sculptTerrainAt = useOasisStore(s => s.sculptTerrainAt)
  const flushTerrainBrushBroadcast = useOasisStore(s => s.flushTerrainBrushBroadcast)
  const saveWorldState = useOasisStore(s => s.saveWorldState)
  const beginUndoBatch = useOasisStore(s => s.beginUndoBatch)
  const commitUndoBatch = useOasisStore(s => s.commitUndoBatch)
  const { setIsDragging } = useContext(DragContext)
  const camera = useThree(s => s.camera)
  const gl = useThree(s => s.gl)
  const [hoverPos, setHoverPos] = useState<[number, number, number] | null>(null)
  const isPainting = useRef(false)
  const isSculpting = useRef(false)
  // Every Raise/Lower stamp changes terrainHeights and rebinds the crosshair
  // listeners. The same stroke must still be active when the finger lifts.
  const sculptStrokeActive = useRef(false)
  const lastSculptPoint = useRef<THREE.Vector3 | null>(null)
  const crosshairRaycasterRef = useRef(new THREE.Raycaster())
  const crosshairPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0))
  const crosshairHitRef = useRef(new THREE.Vector3())
  const crosshairNdcRef = useRef(new THREE.Vector2())

  // The bucket: the whole ground takes the chosen texture, melting outward from the click.
  const fillFrom = useCallback((x: number, z: number) => {
    if (!paintBrushPresetId) return
    setNextGroundFadeOrigin(x, z)
    // The same scale as the brush (one rule): stored as 'preset@scale'.
    setGroundPreset(groundPresetIdWithScale(paintBrushPresetId, useOasisStore.getState().paintBrushStretch))
  }, [paintBrushPresetId, setGroundPreset])

  const brushPreset = useMemo(() =>
    GROUND_PRESETS.find(p => p.id === paintBrushPresetId),
    [paintBrushPresetId],
  )

  // Snap world position to tile grid center — must match paintGroundArea math exactly
  // paintGroundArea centers the brush at Math.floor(cx), Math.floor(cz)
  // Tiles span from floor(x)-half to floor(x)+half, visual center = floor(x)+0.5
  const snapToGrid = useCallback((point: THREE.Vector3): [number, number, number] => {
    const tx = Math.floor(point.x) + 0.5
    const tz = Math.floor(point.z) + 0.5
    return [tx, 0.003, tz]
  }, [])

  const getSculptPreviewPos = useCallback((point: THREE.Vector3): [number, number, number] => {
    return [point.x, sampleTerrainHeightAt(terrainHeights, point.x, point.z) + 0.035, point.z]
  }, [terrainHeights])

  const updateCrosshairNdc = useCallback(() => {
    const canvasRect = gl.domElement.getBoundingClientRect()
    const crosshair = typeof document !== 'undefined'
      ? document.querySelector('[data-oasis-crosshair]')
      : null
    const crosshairRect = crosshair?.getBoundingClientRect()
    const clientX = crosshairRect
      ? crosshairRect.left + crosshairRect.width / 2
      : canvasRect.left + canvasRect.width / 2
    const clientY = crosshairRect
      ? crosshairRect.top + crosshairRect.height / 2
      : canvasRect.top + canvasRect.height / 2
    crosshairNdcRef.current.set(
      ((clientX - canvasRect.left) / Math.max(1, canvasRect.width)) * 2 - 1,
      -(((clientY - canvasRect.top) / Math.max(1, canvasRect.height)) * 2 - 1),
    )
    return crosshairNdcRef.current
  }, [gl])

  const raycastGroundAt = useCallback((ndc: THREE.Vector2) => {
    const raycaster = crosshairRaycasterRef.current
    const hit = crosshairHitRef.current
    raycaster.setFromCamera(ndc, camera)
    if (!raycaster.ray.intersectPlane(crosshairPlaneRef.current, hit)) return null
    hit.y = sampleTerrainHeightAt(terrainHeights, hit.x, hit.z)
    return hit
  }, [camera, terrainHeights])

  const raycastCrosshairGround = useCallback(() => raycastGroundAt(updateCrosshairNdc()), [raycastGroundAt, updateCrosshairNdc])

  useFrame((state, delta) => {
    if (!isSculpting.current || !sculptActive) return
    // A free cursor sculpts under the cursor; a locked pointer or a phone at the crosshair (lib/cursor-aim.ts). Every
    // frame, so a still mouse under a turning camera keeps up.
    const point = (brushFollowsCursor() ? raycastGroundAt(state.pointer) : raycastCrosshairGround()) || lastSculptPoint.current
    if (!point) return
    if (beyondGroundEdge(point.x, point.z)) { sayGroundEdge(); return }
    lastSculptPoint.current = point.clone()
    sculptTerrainAt(point.x, point.z, Math.min(delta, 0.05))
    setHoverPos(getSculptPreviewPos(point))
  })

  const finishStroke = useCallback(() => {
    const shouldSaveSculpt = isSculpting.current
    isPainting.current = false
    isSculpting.current = false
    lastSculptPoint.current = null
    setIsDragging(false)
    commitUndoBatch()
    if (shouldSaveSculpt) {
      flushTerrainBrushBroadcast()
      saveWorldState()
    }
  }, [setIsDragging, commitUndoBatch, saveWorldState, flushTerrainBrushBroadcast])

  const handlePointerDown = useCallback((e: any) => {
    e.stopPropagation()
    const point = e.point as THREE.Vector3
    if (beyondGroundEdge(point.x, point.z)) { sayGroundEdge(); return }
    if (sculptActive) {
      if (e.button !== 0) return
      beginUndoBatch('Sculpt terrain', 'terrain')
      isSculpting.current = true
      lastSculptPoint.current = point.clone()
      setHoverPos(getSculptPreviewPos(point))
      setIsDragging(true)
      sculptTerrainAt(point.x, point.z, 1 / 30)
      return
    }
    if (!texturePaintActive) return
    // Right-click = erase (single tile, own undo command)
    if (e.button === 2) {
      setIsDragging(true) // Block orbit pan during erase — prevents camera lurch
      beginUndoBatch('Erase tile', '🧽')
      eraseGroundTile(point.x, point.z)
      commitUndoBatch()
      setIsDragging(false)
      return
    }
    // ░▒▓ GUARD: only left-click (button 0) paints. Middle-click, extra buttons,
    // or any R3F edge-case event with unexpected button value → ignore silently.
    // Without this, non-left clicks fall through to paint at wild raycast coords. ▓▒░
    if (e.button !== 0) return
    if (groundTool === 'fullpaint') { fillFrom(point.x, point.z); return }
    if (groundErase) {
      setIsDragging(true)
      beginUndoBatch('Erase tile', '🧽')
      eraseGroundTile(point.x, point.z)
      commitUndoBatch()
      setIsDragging(false)
      return
    }
    // Left-click = paint — freeze orbit so drag paints, not rotates
    // ░▒▓ Begin undo batch — entire paint stroke = one undo command ▓▒░
    beginUndoBatch('Paint tiles', '🎨')
    isPainting.current = true
    setIsDragging(true)
    paintGroundArea(point.x, point.z)
  }, [paintGroundArea, eraseGroundTile, setIsDragging, beginUndoBatch, commitUndoBatch, getSculptPreviewPos, sculptActive, texturePaintActive, sculptTerrainAt, groundTool, groundErase, fillFrom])

  const handlePointerUp = useCallback(() => {
    finishStroke()
  }, [finishStroke])

  // The stroke ends when the button is released anywhere (over a villager, a window, off the canvas).
  useEffect(() => {
    const end = () => { if (isPainting.current || isSculpting.current) finishStroke() }
    window.addEventListener('pointerup', end)
    return () => window.removeEventListener('pointerup', end)
  }, [finishStroke])

  useEffect(() => {
    if (!texturePaintActive && !sculptActive) return
    const paintStrokeActive = { current: false }

    const handlePaintAtCrosshair = (event: Event) => {
      if (!texturePaintActive) return
      const phase = (event as CustomEvent<{ phase?: string }>).detail?.phase || 'start'
      if (phase === 'end') {
        if (paintStrokeActive.current) commitUndoBatch()
        paintStrokeActive.current = false
        return
      }
      const hit = raycastCrosshairGround()
      if (!hit) return
      if (beyondGroundEdge(hit.x, hit.z)) { sayGroundEdge(); return }
      if (groundTool === 'fullpaint') { if (phase === 'start') fillFrom(hit.x, hit.z); return }
      if (groundErase) { eraseGroundTile(hit.x, hit.z); return }
      if (!paintStrokeActive.current) {
        beginUndoBatch('Paint tiles', 'paint')
        paintStrokeActive.current = true
      }
      paintGroundArea(hit.x, hit.z)
      setHoverPos(snapToGrid(hit))
    }

    const handleTerrainBrushAtCrosshair = (event: Event) => {
      if (!sculptActive) return
      const phase = (event as CustomEvent<{ phase?: string }>).detail?.phase || 'start'
      if (phase === 'end') {
        const shouldSave = sculptStrokeActive.current
        if (sculptStrokeActive.current) commitUndoBatch()
        sculptStrokeActive.current = false
        if (shouldSave) {
          flushTerrainBrushBroadcast()
          saveWorldState()
        }
        return
      }
      const hit = raycastCrosshairGround()
      if (!hit) return
      if (beyondGroundEdge(hit.x, hit.z)) { sayGroundEdge(); return }
      if (!sculptStrokeActive.current) {
        beginUndoBatch('Sculpt terrain', 'terrain')
        sculptStrokeActive.current = true
      }
      sculptTerrainAt(hit.x, hit.z, 1 / 18)
      setHoverPos(getSculptPreviewPos(hit))
    }

    window.addEventListener('oasis:paint-at-crosshair', handlePaintAtCrosshair)
    window.addEventListener('oasis:terrain-brush-at-crosshair', handleTerrainBrushAtCrosshair)
    return () => {
      window.removeEventListener('oasis:paint-at-crosshair', handlePaintAtCrosshair)
      window.removeEventListener('oasis:terrain-brush-at-crosshair', handleTerrainBrushAtCrosshair)
    }
  }, [beginUndoBatch, commitUndoBatch, getSculptPreviewPos, paintGroundArea, raycastCrosshairGround, saveWorldState, flushTerrainBrushBroadcast, sculptActive, sculptTerrainAt, snapToGrid, texturePaintActive, groundTool, groundErase, fillFrom, eraseGroundTile])

  const handlePointerMove = useCallback((e: any) => {
    const point = e.point as THREE.Vector3
    setHoverPos(sculptActive ? getSculptPreviewPos(point) : snapToGrid(point))
    if (isSculpting.current) {
      lastSculptPoint.current = point.clone()
      return
    }
    // Drag-painting
    if (texturePaintActive && isPainting.current) {
      if (beyondGroundEdge(point.x, point.z)) { sayGroundEdge(); return }
      paintGroundArea(point.x, point.z)
    }
  }, [snapToGrid, getSculptPreviewPos, paintGroundArea, sculptActive, texturePaintActive])

  return (
    <>
      {/* Invisible click plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.002, 0]}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerMove={handlePointerMove}
        // A villager passing between the cursor and the ground used to end the stroke here (the owner, 1 Dec: raising
        // stops over a villager); the stroke now ends on the button's release (window pointerup below).
        onPointerLeave={() => setHoverPos(null)}
        onContextMenu={(e: any) => e.nativeEvent?.preventDefault?.()}
      >
        {/* Wider than the ground, so a click past the edge lands and is told why nothing happens. */}
        <planeGeometry args={[GROUND_SIZE * 4, GROUND_SIZE * 4]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Brush preview at cursor */}
      {hoverPos && (sculptActive || brushPreset) && (
        <BrushPreview
          position={hoverPos}
          size={sculptActive ? terrainBrushRadius : paintBrushSize}
          color={sculptActive ? (terrainBrushDirection === 'down' ? '#60A5FA' : '#F59E0B') : (brushPreset?.color || '#34D399')}
          shape={sculptActive ? 'circle' : 'square'}
        />
      )}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ░▒▓█ GROUND PLANE — The mother of all ground rendering █▓▒░
// Base ground (when preset !== 'none') + painted tiles + paint mode overlay
// Tiles + overlays ALWAYS render, even on void — only the base plane is optional
// ═══════════════════════════════════════════════════════════════════════════════

interface GroundPlaneProps {
  preset: GroundPreset
  groundTiles: Record<string, string>
  paintMode: boolean
  customGroundPresets?: GroundPreset[]
  /** A full paint's scale in metres per picture (the ground id's @suffix); null: the texture's own size. */
  groundScale?: number | null
  /** Slide stage only. A wider plane, same tiles. Omitted: the ordinary 100 m ground. */
  span?: number
}

/** A vault deck has no ground texture. A flat colour still covers the stage, and fades before the plane's edge. */
function StageColorGround({ span, color }: { span: number; color: string }) {
  const groupRef = useRef<THREE.Group>(null)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const mapRef = useRef<THREE.Texture | null>(null)
  const horizon = useMemo(() => horizonUniformValues(), [])
  const binding = useMemo<HorizonGround>(() => ({ group: null, map: mapRef, baseRepeat: 1, span, camXZ: horizon.uCamXZ }), [horizon, span])
  useHorizonBinding(binding)
  useLayoutEffect(() => {
    if (groupRef.current) binding.group = groupRef.current
  })
  useEffect(() => {
    const material = matRef.current
    if (!material) return
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFade0 = horizon.uFade0
      shader.uniforms.uFade1 = horizon.uFade1
      shader.uniforms.uCamXZ = { value: horizon.uCamXZ }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${HORIZON_VARYING}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${HORIZON_VERTEX}`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${HORIZON_VARYING}\n${HORIZON_UNIFORMS}`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${HORIZON_FRAGMENT}`)
    }
    material.customProgramCacheKey = () => 'oasis-stage-horizon'
    material.needsUpdate = true
  }, [horizon])
  return (
    <group ref={groupRef}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, GROUND_PLANE_Y, 0]} receiveShadow>
        <planeGeometry args={[span, span]} />
        <meshStandardMaterial
          ref={matRef}
          color={color}
          roughness={1}
          metalness={0}
          side={THREE.DoubleSide}
          transparent
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>
    </group>
  )
}

export function GroundPlane({ preset, groundTiles, paintMode, customGroundPresets = [], groundScale = null, span }: GroundPlaneProps) {
  const showBase = preset.id !== 'none' && Boolean(preset.assetName || preset.customTextureUrl)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const terrainBrushPanelOpen = useOasisStore(s => s.terrainBrushPanelOpen)
  const terrainBrushMode = useOasisStore(s => s.terrainBrushMode)
  const reliefActive = hasTerrainRelief(terrainHeights)
  const sculptActive = terrainBrushPanelOpen && terrainBrushMode === 'sculpt'
  const showBrushOverlay = paintMode || sculptActive

  // Painted cells by (texture, scale): one mesh each (lib/forge/painted-ground.ts). Stored values stay as they were:
  // 'presetId' or 'presetId@scale', the scale read as metres per picture.
  const tileGroups = useMemo(() => {
    const groups: Record<string, { presetId: string; stretch: number; cells: Array<[number, number, number]> }> = {}
    for (const [key, raw] of Object.entries(groundTiles)) {
      const [xs, zs] = key.split(',')
      const x = parseInt(xs, 10)
      const z = parseInt(zs, 10)
      if (isNaN(x) || isNaN(z)) continue
      const { presetId, stretch } = parseGroundCellValue(raw)
      const groupKey = `${presetId}__${stretch}`
      if (!groups[groupKey]) groups[groupKey] = { presetId, stretch, cells: [] }
      groups[groupKey].cells.push([x, z, stretch])
    }
    return groups
  }, [groundTiles])

  return (
    <group>
      {/* A slide stage passes span. That plane is the floor the collision holds, even when a
          saved sculpt vertex would otherwise select the ordinary 100 m relief mesh. */}
      {span != null
        ? (showBase ? <BaseGround preset={preset} scale={groundScale} span={span} follow /> : <StageColorGround span={span} color={preset.color} />)
        : reliefActive
          ? <ReliefGround preset={showBase ? preset : reliefSand} heights={terrainHeights} scale={showBase ? groundScale : null} />
          : showBase
            ? <BaseGround preset={preset} scale={groundScale} span={span} follow={false} />
            : null}

      {/* ░▒▓ Painted ground — one mesh per (texture, scale), on the height map ▓▒░ */}
      {Object.entries(tileGroups).map(([groupKey, { presetId, stretch, cells }]) => {
        const tilePreset = GROUND_PRESETS.find(p => p.id === presetId)
          || customGroundPresets.find(p => p.id === presetId)
        if (!tilePreset || (!tilePreset.assetName && !tilePreset.customTextureUrl)) return null
        return <PaintedGroundRenderer key={groupKey} preset={tilePreset} cells={cells} pictureMetres={paintedPictureMetres(stretch)} heights={reliefActive && span == null ? terrainHeights : null} />
      })}

      {/* ░▒▓ Paint mode overlays ▓▒░ */}
      {showBrushOverlay && <PaintGridOverlay />}
      {showBrushOverlay && <PaintOverlay texturePaintActive={paintMode} sculptActive={sculptActive} />}
    </group>
  )
}

// ▓▓▓▓【G̸R̸O̸U̸N̸D̸】▓▓▓▓ॐ▓▓▓▓【P̸L̸A̸N̸E̸】▓▓▓▓ॐ▓▓▓▓【T̸I̸L̸E̸S̸】▓▓▓▓
