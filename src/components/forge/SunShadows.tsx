'use client'

// ░▒▓ SUN SHADOWS — soft shadows from the world's sun (Settings → Graphics → Shadows) ▓▒░
// Off / Avatars only / All, with quality (map resolution), softness, strength and refresh rate.
// The world's first directional light casts; one shadow map covers a 64 m square ahead of the
// camera. See src/lib/forge/sun-shadow.ts for the rules. Nothing here changes how the world is
// lit: the light keeps its direction and strength, it only moves along with the view so that its
// shadow map covers what is on screen.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { useSavedGraphicsPrefs } from '../../lib/use-graphics-prefs'
import { capGraphicsPrefs, capsForLevel, getFlopLevel } from '../../lib/flop-saver'
import { useFrameWhen } from '../../lib/use-frame-when'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
import { useQuestLiteActive } from '../../lib/quest-lite'
import { useOasisStore } from '../../store/oasisStore'
import type { ShadowMode } from '../../lib/graphics-prefs'
import {
  shadowAmbientDim, shadowCastersMoved, shadowRadiusTexels, shadowRefreshDue, shadowTexelMetres, snapShadowCenter, sunDirection, sunShadowAmbientChunks,
  wantedShadowCenter, SUN_SHADOW_DIM_UNIFORM, SUN_SHADOW_DISTANCE, SUN_SHADOW_HALF_SIZE, SUN_SHADOW_MAP_SIZES, SUN_SHADOW_MOVING_HOLD_MS,
} from '../../lib/forge/sun-shadow'

// ── A sun shadow also dims the ambient and sky light (see sunShadowAmbientChunks) ───────────────
// The GLSL is added to three's shader chunks once, before any material compiles. How much it
// dims is one shared uniform, handed to every material as it compiles, so the Strength slider
// works without recompiling anything.

/** The shared uniform: 0 (no extra dim) .. 0.9. */
export const sunShadowDimUniform = { value: 0 }

const CHUNK_MARK = '/* oasis-sun-shadow */'
function patchChunk(name: 'shadowmap_pars_fragment' | 'lights_fragment_end', glsl: string): void {
  // Drop what an earlier version of this module appended (hot reload), then append.
  const current = THREE.ShaderChunk[name]
  const legacy = current.indexOf('/* oasis-sun-shadow')
  THREE.ShaderChunk[name] = `${legacy >= 0 ? current.slice(0, legacy).trimEnd() : current}\n${CHUNK_MARK}${glsl}`
}
const chunks = sunShadowAmbientChunks(THREE.ShaderChunk.lights_fragment_begin)
THREE.ShaderChunk.lights_fragment_begin = chunks.direct
patchChunk('shadowmap_pars_fragment', chunks.declare)
patchChunk('lights_fragment_end', chunks.apply)

// Every material that keeps three's default `onBeforeCompile` gets the uniform. A material with
// its own hook (the ground's detail layer) adds it itself, or is left at 0: no extra dim.
type CompiledShader = { uniforms: Record<string, { value: unknown }> }
const materialProto = THREE.Material.prototype as unknown as { onBeforeCompile: (shader: CompiledShader) => void; __oasisSunShadow?: boolean }
if (!materialProto.__oasisSunShadow) {
  materialProto.__oasisSunShadow = true
  materialProto.onBeforeCompile = function (shader: CompiledShader) {
    shader.uniforms[SUN_SHADOW_DIM_UNIFORM] = sunShadowDimUniform
  }
}

/** Set on the directional lights the world owns (WorldLightsSection), with their stored position. */
export const WORLD_SUN_FLAG = 'oasisWorldSun'
/** Set on an avatar's scene root (VRM bodies, the player): its meshes cast in "Avatars only". */
export const AVATAR_FLAG = 'oasisAvatar'

const CAST_HOME = 'oasisCastHome'
const RECEIVE_HOME = 'oasisReceiveHome'
/** Casters and the sun are looked up again this often (new objects join within a second). */
const RESCAN_MS = 1000
/** A sun the world should have is looked for every frame this long after its lights changed. */
const SUN_EAGER_MS = 10_000

type ShadowMesh = THREE.Mesh & { userData: Record<string, unknown> }

function isSolid(mesh: THREE.Mesh): boolean {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  return materials.every(material => material && material.visible !== false && !material.transparent && material.depthWrite !== false)
}

/**
 * Sets every mesh's castShadow / receiveShadow for the mode ('off' puts back what each mesh had),
 * and collects into `movers` the roots whose movement should redraw the map: avatars always,
 * placed world objects when they cast.
 */
export function assignCasters(scene: THREE.Scene, mode: ShadowMode, movers: THREE.Object3D[], parked = false): void {
  movers.length = 0
  const visit = (object: THREE.Object3D, avatar: boolean, worldObject: boolean) => {
    if (object.userData[AVATAR_FLAG] && !avatar) {
      avatar = true
      movers.push(object)
    }
    if (typeof object.userData.oasisObjectId === 'string' && !worldObject) {
      worldObject = true
      if (mode === 'all' && !avatar) movers.push(object)
    }
    const mesh = object as ShadowMesh
    if (mesh.isMesh) {
      if (mesh.userData[CAST_HOME] === undefined) {
        mesh.userData[CAST_HOME] = mesh.castShadow
        mesh.userData[RECEIVE_HOME] = mesh.receiveShadow
      }
      const castHome = mesh.userData[CAST_HOME] as boolean
      const receiveHome = mesh.userData[RECEIVE_HOME] as boolean
      let cast = castHome
      let receive = receiveHome
      if (mode === 'off') {
        // as each mesh was
      } else if (avatar) {
        cast = castHome
      } else if (mode === 'avatars') {
        cast = false
      } else if (worldObject) {
        const solid = isSolid(mesh)
        cast = solid
        receive = receiveHome || solid
      }
      // receiveShadow is a per-draw uniform, so a parked map can stay in the
      // shader layout without being redrawn or sampled.
      if (parked) receive = false
      if (mesh.castShadow !== cast) mesh.castShadow = cast
      if (mesh.receiveShadow !== receive) mesh.receiveShadow = receive
    }
    for (const child of object.children) visit(child, avatar, worldObject)
  }
  visit(scene, false, false)
}

export function findSun(scene: THREE.Scene): THREE.DirectionalLight | null {
  let sun: THREE.DirectionalLight | null = null
  scene.traverseVisible(object => {
    if (!sun && (object as THREE.DirectionalLight).isDirectionalLight && object.userData[WORLD_SUN_FLAG]) sun = object as THREE.DirectionalLight
  })
  return sun
}

/** Does the world have a sun that should be in the scene (its light can arrive some frames after the world's data)? */
export function expectsSun(lights: readonly { type: string; visible?: boolean }[]): boolean {
  return lights.some(light => light.type === 'directional' && light.visible !== false)
}

export function isVisibleInScene(object: THREE.Object3D, scene: THREE.Scene): boolean {
  for (let parent: THREE.Object3D | null = object; parent?.visible; parent = parent.parent) {
    if (parent === scene) return true
  }
  return false
}

/** Hands a light back as the world stored it. */
function releaseSun(sun: THREE.DirectionalLight | null): void {
  if (!sun) return
  const home = sun.userData[WORLD_SUN_FLAG] as [number, number, number] | undefined
  sun.castShadow = false
  if (home) sun.position.set(home[0], home[1], home[2])
  sun.target.position.set(0, 0, 0)
  sun.target.updateMatrixWorld()
  sun.target.removeFromParent()
}

/** No sun shadows on a phone (Perf, 28 Nov: on the owner's phone the only caster left, his own body, threw a long
 *  dusk shadow that swept over the world and vanished as the shadow area followed the camera and FlopSaver toggled
 *  shadows; "so eerie"). Read once: a phone stays a phone. */
const PHONE_NO_SHADOWS = typeof window !== 'undefined' && isProbablyMobileDevice()

/**
 * What <Canvas> gets as `shadows`. R3F writes that prop onto the renderer at every render of the Canvas; without one it
 * switched shadows off until the next frame, and whatever compiled in between was made for a world without shadows.
 * One object, kept at what SunShadows wants, so a render changes nothing.
 */
export const canvasShadows: { enabled: boolean; type: THREE.ShadowMapType } = { enabled: false, type: THREE.PCFShadowMap }

export function SunShadows() {
  const chosen = useSavedGraphicsPrefs()
  const questLite = useQuestLiteActive()
  const shadowsDisabled = PHONE_NO_SHADOWS || questLite
  // Keep the sun's shader layout when its shadows turn off. A phone, Quest Lite,
  // or a desktop starting with Shadows Off still starts without shadow programs.
  const [shadowLayoutUsed, setShadowLayoutUsed] = useState(false)
  useEffect(() => {
    if (!shadowsDisabled && chosen.shadows !== 'off') setShadowLayoutUsed(true)
  }, [shadowsDisabled, chosen.shadows])
  const keepShadowLayout = !shadowsDisabled && (chosen.shadows !== 'off' || shadowLayoutUsed)
  const gl = useThree(s => s.gl)
  const scene = useThree(s => s.scene)
  const state = useRef({
    sun: null as THREE.DirectionalLight | null,
    level: -1,
    chosen,
    effective: chosen,
    mapSize: 0,
    worldLights: useOasisStore.getState().worldLights,
    lightsAt: performance.now(),
    scannedAt: -Infinity,
    drawnAt: -Infinity,
    movedAt: -Infinity,
    center: new THREE.Vector3(Number.NaN, 0, 0),
    wanted: new THREE.Vector3(),
    snapped: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    cameraPosition: new THREE.Vector3(),
    movers: [] as THREE.Object3D[],
    places: { places: new Float32Array(96), count: 0 },
    /** Redraws in the last second (dev readout). */
    draws: 0, drawsWindowAt: 0, drawsPerSecond: 0,
  })

  useLayoutEffect(() => {
    const changed = gl.shadowMap.enabled !== keepShadowLayout || gl.shadowMap.type !== THREE.PCFShadowMap
    gl.shadowMap.enabled = canvasShadows.enabled = keepShadowLayout
    gl.shadowMap.type = THREE.PCFShadowMap
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = keepShadowLayout
    state.current.scannedAt = -Infinity
    state.current.center.x = Number.NaN
    if (!keepShadowLayout) {
      releaseSun(state.current.sun)
      state.current.sun = null
      assignCasters(scene, 'off', state.current.movers)
      sunShadowDimUniform.value = 0
    }
    if (changed) {
      scene.traverse(object => {
        const material = (object as THREE.Mesh).material
        if (!material) return
        for (const m of Array.isArray(material) ? material : [material]) m.needsUpdate = true
      })
    }
  }, [keepShadowLayout, gl, scene])

  useEffect(() => () => {
    releaseSun(state.current.sun)
    state.current.sun = null
    assignCasters(scene, 'off', state.current.movers)
    gl.shadowMap.enabled = canvasShadows.enabled = false
    sunShadowDimUniform.value = 0
  }, [gl, scene])

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    const host = window as unknown as { __oasisSunShadows?: unknown }
    host.__oasisSunShadows = { drawsPerSecond: () => state.current.drawsPerSecond, movers: () => state.current.movers.length }
    return () => { delete host.__oasisSunShadows }
  }, [])

  useFrameWhen(keepShadowLayout, ({ camera }) => {
    const s = state.current
    const now = performance.now()
    const level = getFlopLevel()
    if (s.level !== level || s.chosen !== chosen) {
      s.level = level
      s.chosen = chosen
      s.effective = capGraphicsPrefs(chosen, capsForLevel(level))
      s.scannedAt = -Infinity
      s.center.x = Number.NaN
    }
    const { shadows: mode, shadowQuality, shadowSoftness, shadowStrength, shadowRefresh } = s.effective
    const parked = mode === 'off'
    const mapSize = SUN_SHADOW_MAP_SIZES[shadowQuality]
    sunShadowDimUniform.value = parked ? 0 : shadowAmbientDim(shadowStrength)

    // R3F writes the Canvas's `shadows` prop (canvasShadows) onto the renderer at each render of the Canvas. Should
    // anything else have switched shadows off, put them back before this frame draws.
    if (!gl.shadowMap.enabled || gl.shadowMap.autoUpdate) {
      gl.shadowMap.enabled = true
      gl.shadowMap.type = THREE.PCFShadowMap
      gl.shadowMap.autoUpdate = false
      gl.shadowMap.needsUpdate = true
    }

    // A world can replace the sun between scans. Arm its replacement before
    // drawing the existing meshes with a transient no-shadow shader layout.
    const worldLights = useOasisStore.getState().worldLights
    // Its first frame counts too: found up to a second later, it compiled every material in view again with shadows.
    if (s.worldLights !== worldLights) s.lightsAt = now
    const sunArrived = !s.sun && now - s.lightsAt < SUN_EAGER_MS && expectsSun(worldLights) && findSun(scene) !== null
    if (s.worldLights !== worldLights || sunArrived || (s.sun && !isVisibleInScene(s.sun, scene)) || now - s.scannedAt >= RESCAN_MS) {
      s.worldLights = worldLights
      s.scannedAt = now
      const sun = findSun(scene)
      if (sun !== s.sun) {
        releaseSun(s.sun)
        s.sun = sun
        s.center.x = Number.NaN
      }
      assignCasters(scene, mode, s.movers, parked)
    }

    if (parked) gl.shadowMap.needsUpdate = false
    const sun = s.sun
    if (!sun) return
    const toSun = sunDirection(sun.userData[WORLD_SUN_FLAG] as [number, number, number])
    if (!toSun) {
      // A sun at the horizon: shadows would run across the whole world. None.
      if (sun.castShadow) releaseSun(sun)
      return
    }

    if (s.mapSize !== mapSize) {
      s.mapSize = mapSize
      if (sun.shadow.map) {
        sun.shadow.map.dispose()
        ;(sun.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null
      }
      sun.shadow.mapSize.set(mapSize, mapSize)
      s.center.x = Number.NaN
    }
    if (!sun.castShadow) {
      sun.castShadow = true
      sun.shadow.mapSize.set(mapSize, mapSize)
      const box = sun.shadow.camera
      box.left = -SUN_SHADOW_HALF_SIZE
      box.right = SUN_SHADOW_HALF_SIZE
      box.top = SUN_SHADOW_HALF_SIZE
      box.bottom = -SUN_SHADOW_HALF_SIZE
      box.near = 1
      box.far = SUN_SHADOW_DISTANCE * 2
      box.updateProjectionMatrix()
      if (!sun.target.parent) scene.add(sun.target)
      s.center.x = Number.NaN
    }
    if (parked) return

    const radius = shadowRadiusTexels(shadowSoftness, mapSize)
    if (sun.shadow.radius !== radius) {
      sun.shadow.radius = radius
      // A wider filter reads depth further from the pixel: lift the bias with it, or flat ground shades itself.
      sun.shadow.bias = -0.00025 - 0.00008 * radius
      sun.shadow.normalBias = Math.max(0.03, shadowTexelMetres(mapSize) * (1.5 + radius * 0.5))
    }

    camera.getWorldDirection(s.forward)
    camera.getWorldPosition(s.cameraPosition)
    wantedShadowCenter(s.cameraPosition, s.forward, s.wanted)
    snapShadowCenter(s.wanted, toSun, shadowTexelMetres(mapSize), s.snapped)
    const recentred = !(s.snapped.distanceToSquared(s.center) < 1e-8)
    if (recentred) {
      s.center.copy(s.snapped)
      sun.target.position.copy(s.center)
      sun.position.copy(s.center).addScaledVector(toSun, SUN_SHADOW_DISTANCE)
      sun.target.updateMatrixWorld()
      sun.updateMatrixWorld()
    }

    if (shadowCastersMoved(s.movers, s.places)) s.movedAt = now
    const moving = now - s.movedAt < SUN_SHADOW_MOVING_HOLD_MS
    if (shadowRefreshDue({ refresh: shadowRefresh, msSinceDraw: now - s.drawnAt, recentred, moving })) {
      gl.shadowMap.needsUpdate = true
      s.drawnAt = now
      s.draws += 1
    }
    if (now - s.drawsWindowAt >= 1000) {
      s.drawsPerSecond = Math.round((s.draws * 1000) / (now - s.drawsWindowAt))
      s.draws = 0
      s.drawsWindowAt = now
    }
  })

  return null
}
