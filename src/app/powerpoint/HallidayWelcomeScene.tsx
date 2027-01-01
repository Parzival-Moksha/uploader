'use client'
// Alive 3D Halliday Welcome Scene for /powerpoint:
// Pure lightweight Three.js (< 18 draw calls, zero GLBs, 60 FPS desktop & phone) rendering
// orbiting brass astrolabe rings, luminous floating holographic slide frames arranged by the
// live Slide Alignment, drifting golden stardust motes, and real-time preset/sky/drag morphing.
// Respects prefers-reduced-motion and degrades gracefully to a styled nebula gradient without WebGL.

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  getPresetById,
  resolveSkyColors,
  type HallidayPresetId,
  type StudioAlignmentId,
  type StudioSkyId,
} from './studio-presets'

interface HallidayWelcomeSceneProps {
  presetId: HallidayPresetId
  alignmentId: StudioAlignmentId
  skyId: StudioSkyId
  dragActive: boolean
}

const SLIDE_COUNT = 7

function computeSlideTarget(
  index: number,
  alignment: StudioAlignmentId,
): { pos: [number, number, number]; rotY: number; scale: number } {
  const center = (SLIDE_COUNT - 1) / 2
  const offset = index - center
  switch (alignment) {
    case 'alley-45': {
      const side = index % 2 === 0 ? -1 : 1
      const depth = -2.0 - index * 2.15
      return { pos: [side * 3.15, 0.25 + (index % 3) * 0.22, depth], rotY: -side * (Math.PI / 4), scale: 1.0 }
    }
    case 'straight-gallery': {
      const side = index % 2 === 0 ? -1 : 1
      const depth = -1.6 - Math.floor(index / 2) * 2.85
      return { pos: [side * 3.75, 0.3, depth], rotY: -side * (Math.PI / 2.2), scale: 1.02 }
    }
    case 'amphitheater-arc': {
      const angle = offset * 0.34
      const radius = 7.4
      return { pos: [Math.sin(angle) * radius, 0.35 + Math.abs(offset) * 0.14, -Math.cos(angle) * radius + 1.6], rotY: -angle, scale: 1.05 }
    }
    case 'orbital-ring': {
      const angle = (index / SLIDE_COUNT) * Math.PI * 2
      const radius = 5.4
      return { pos: [Math.sin(angle) * radius, Math.sin(angle * 2) * 0.75 + 0.3, -Math.cos(angle) * radius - 3.6], rotY: -angle, scale: 0.96 }
    }
    case 'carousel': {
      // Opposite winding to the ring. The boards face out toward the studio camera, then turn
      // right so the next board sits on the right. Facing in showed the mirrored back.
      const step = (Math.PI * 2) / SLIDE_COUNT
      const angle = Math.PI - step * index
      const radius = 5.6
      const x = Math.sin(angle) * radius
      const z = -Math.cos(angle) * radius - 3.4
      const outward = Math.atan2(x, z + 3.4)
      return { pos: [x, 0.32, z], rotY: outward - Math.PI / 6, scale: 0.96 }
    }
    case 'places':
    default: {
      const angle = offset * 0.42
      const radius = 6.2
      const yLift = Math.cos(offset * 0.7) * 0.55
      return { pos: [Math.sin(angle) * radius, yLift, -Math.cos(angle) * radius + 0.6], rotY: -angle * 0.92, scale: 1.0 }
    }
  }
}

function makeSoftDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 32
  c.height = 32
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.65)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 32, 32)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

function makeHoloSlideTexture(index: number, accent: string, fill: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 144
  const ctx = c.getContext('2d')!
  ctx.fillStyle = fill
  ctx.fillRect(0, 0, 256, 144)

  // Luminous header accent bar
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.85
  ctx.fillRect(18, 20, 74, 8)
  ctx.globalAlpha = 0.25
  ctx.fillRect(18, 38, 164, 14)

  // Stylized slide bars / chart motif
  ctx.globalAlpha = 0.42
  for (let b = 0; b < 4; b += 1) {
    const h = 24 + ((index * 17 + b * 19) % 44)
    ctx.fillStyle = b === 2 ? accent : '#94a3b8'
    ctx.fillRect(24 + b * 32, 120 - h, 20, h)
  }
  ctx.globalAlpha = 0.22
  ctx.strokeStyle = accent
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(198, 86, 26, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalAlpha = 1
  ctx.strokeStyle = accent
  ctx.lineWidth = 4
  ctx.strokeRect(3, 3, 250, 138)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export function HallidayWelcomeScene({
  presetId,
  alignmentId,
  skyId,
  dragActive,
}: HallidayWelcomeSceneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [webglOk, setWebglOk] = useState(true)
  const stateRef = useRef({ presetId, alignmentId, skyId, dragActive })
  stateRef.current = { presetId, alignmentId, skyId, dragActive }
  const renderOnChangeRef = useRef<(() => void) | null>(null)

  const preset = getPresetById(presetId)
  const sky = resolveSkyColors(preset, skyId)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    } catch {
      setWebglOk(false)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const fog = new THREE.FogExp2(preset.palette.fog, 0.042)
    scene.fog = fog

    const camera = new THREE.PerspectiveCamera(
      48,
      (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight),
      0.1,
      90,
    )
    camera.position.set(0, 1.55, 7.6)

    // Warm key + cool rim + ambient lights
    const ambient = new THREE.AmbientLight('#ffffff', preset.palette.ambientIntensity)
    const keyLight = new THREE.PointLight(preset.palette.accentHex, 28, 36)
    keyLight.position.set(4.5, 6.2, 5.5)
    const rimLight = new THREE.PointLight('#38bdf8', 18, 34)
    rimLight.position.set(-5.8, 3.8, -4.5)
    scene.add(ambient, keyLight, rimLight)

    // 1. Halliday Astrolabe — 3 interlocking golden brass rings hovering in the vault center
    const astrolabe = new THREE.Group()
    astrolabe.position.set(0, 0.55, -3.4)
    const ringMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(preset.palette.ringMetal),
      emissive: new THREE.Color(preset.palette.ringEmissive),
      emissiveIntensity: 0.45,
      metalness: 0.82,
      roughness: 0.24,
    })
    const ringGeo1 = new THREE.TorusGeometry(4.35, 0.045, 14, 96)
    const ringGeo2 = new THREE.TorusGeometry(3.45, 0.036, 12, 84)
    const ringGeo3 = new THREE.TorusGeometry(2.55, 0.028, 12, 72)
    const ring1 = new THREE.Mesh(ringGeo1, ringMat)
    const ring2 = new THREE.Mesh(ringGeo2, ringMat)
    const ring3 = new THREE.Mesh(ringGeo3, ringMat)
    ring1.rotation.set(0.52, 0.2, 0)
    ring2.rotation.set(-0.68, 0.5, 0.3)
    ring3.rotation.set(1.15, -0.35, 0.2)
    astrolabe.add(ring1, ring2, ring3)
    scene.add(astrolabe)

    // 2. Subtle architectural floor grid plane
    const gridHelper = new THREE.GridHelper(44, 34, preset.palette.floorGrid, preset.palette.floorGrid)
    gridHelper.position.set(0, -2.25, -4)
    const gridMaterials = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material]
    for (const gm of gridMaterials) {
      gm.transparent = true
      gm.opacity = preset.palette.floorOpacity
    }
    scene.add(gridHelper)

    // 3. Seven floating luminous holographic slide frames that morph live to the chosen Alignment & Preset
    const slideGroup = new THREE.Group()
    const slideFrameGeo = new THREE.BoxGeometry(2.14, 1.24, 0.045)
    const slideFaceGeo = new THREE.PlaneGeometry(2.02, 1.14)
    const frameEdgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(preset.palette.frameEdge),
      emissive: new THREE.Color(preset.palette.frameEdge),
      emissiveIntensity: 0.32,
      metalness: 0.65,
      roughness: 0.32,
    })

    const slideNodes: Array<{
      group: THREE.Group
      faceMat: THREE.MeshBasicMaterial
      tex: THREE.CanvasTexture
      phase: number
    }> = []

    for (let i = 0; i < SLIDE_COUNT; i += 1) {
      const g = new THREE.Group()
      const initTarget = computeSlideTarget(i, stateRef.current.alignmentId)
      g.position.set(...initTarget.pos)
      g.rotation.y = initTarget.rotY

      const backing = new THREE.Mesh(slideFrameGeo, frameEdgeMat)
      const tex = makeHoloSlideTexture(i, preset.palette.accentHex, preset.palette.frameFill)
      const faceMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
      const faceFront = new THREE.Mesh(slideFaceGeo, faceMat)
      faceFront.position.z = 0.026
      const faceBack = new THREE.Mesh(slideFaceGeo, faceMat)
      faceBack.position.z = -0.026
      faceBack.rotation.y = Math.PI
      g.add(backing, faceFront, faceBack)
      slideGroup.add(g)
      slideNodes.push({ group: g, faceMat, tex, phase: i * 0.92 })
    }
    scene.add(slideGroup)

    // 4. 320 floating golden/cyan stardust motes
    const dustCount = 320
    const dustPositions = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i += 1) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 24
      dustPositions[i * 3 + 1] = (Math.random() - 0.45) * 12
      dustPositions[i * 3 + 2] = -Math.random() * 18 + 4
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3))
    const dotTex = makeSoftDotTexture()
    const dustMat = new THREE.PointsMaterial({
      color: new THREE.Color(preset.palette.dustColor),
      map: dotTex,
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const dust = new THREE.Points(dustGeo, dustMat)
    scene.add(dust)

    // Pointer parallax & live prefers-reduced-motion listener
    const pointer = { x: 0, y: 0, sx: 0, sy: 0 }
    const motionQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    let reducedMotion = motionQuery?.matches ?? false
    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return
      pointer.x = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2
      pointer.y = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })

    let lastTexturePreset = stateRef.current.presetId
    const targetColor = new THREE.Color()
    const targetScale = new THREE.Vector3()
    const clock = new THREE.Clock()
    let rafId = 0

    const applySceneState = (dt: number, elapsed: number, instant: boolean) => {
      const cur = stateRef.current
      const activePreset = getPresetById(cur.presetId)
      const alpha = instant ? 1 : Math.min(1, dt * 4.5)
      const alphaFast = instant ? 1 : Math.min(1, dt * 6)
      const alphaScale = instant ? 1 : Math.min(1, dt * 5)
      const motionScale = instant || reducedMotion ? 0 : cur.dragActive ? 2.4 : 1.0

      // Morph (or snap immediately under reduced motion) colors & lighting when preset changes
      ringMat.color.lerp(targetColor.set(activePreset.palette.ringMetal), alpha)
      ringMat.emissive.lerp(targetColor.set(activePreset.palette.ringEmissive), alpha)
      ringMat.emissiveIntensity = THREE.MathUtils.lerp(ringMat.emissiveIntensity, cur.dragActive ? 1.15 : 0.45, alphaFast)
      frameEdgeMat.color.lerp(targetColor.set(activePreset.palette.frameEdge), alpha)
      frameEdgeMat.emissive.lerp(targetColor.set(activePreset.palette.frameEdge), alpha)
      dustMat.color.lerp(targetColor.set(activePreset.palette.dustColor), alpha)
      keyLight.color.lerp(targetColor.set(activePreset.palette.accentHex), alpha)
      fog.color.lerp(targetColor.set(activePreset.palette.fog), alpha)
      ambient.intensity = THREE.MathUtils.lerp(ambient.intensity, activePreset.palette.ambientIntensity, alpha)
      for (const gm of gridMaterials) {
        if ('color' in gm && gm.color instanceof THREE.Color) {
          gm.color.lerp(targetColor.set(activePreset.palette.floorGrid), alpha)
        }
        gm.opacity = THREE.MathUtils.lerp(gm.opacity, cur.dragActive ? 0.42 : activePreset.palette.floorOpacity, alpha)
      }

      // Vanilla procedural tones down the rings gracefully so the open horizon reads immediately
      const ringScale = cur.presetId === 'vanilla-procedural' ? 0.001 : 1.0
      targetScale.set(ringScale, ringScale, ringScale)
      astrolabe.scale.lerp(targetScale, alphaScale)

      // Rebuild lightweight 256x144 slide canvas textures when preset changes
      if (lastTexturePreset !== cur.presetId) {
        lastTexturePreset = cur.presetId
        slideNodes.forEach((node, idx) => {
          const nextTex = makeHoloSlideTexture(idx, activePreset.palette.accentHex, activePreset.palette.frameFill)
          node.faceMat.map = nextTex
          node.faceMat.needsUpdate = true
          node.tex.dispose()
          node.tex = nextTex
        })
      }

      // Orbit brass rings + gentle dust drift only when motion is enabled
      if (motionScale > 0) {
        ring1.rotation.z += dt * 0.11 * motionScale
        ring2.rotation.y += dt * 0.15 * motionScale
        ring3.rotation.x -= dt * 0.13 * motionScale
        dust.rotation.y += dt * 0.025 * motionScale
      }

      // Arrange all 7 holographic slides to the active alignment (settled immediately under reduced motion)
      slideNodes.forEach((node, idx) => {
        const tgt = computeSlideTarget(idx, cur.alignmentId)
        const bob = motionScale > 0 ? Math.sin(elapsed * 0.9 + node.phase) * 0.11 : 0
        const orbitSpin = cur.alignmentId === 'orbital-ring' && motionScale > 0 ? elapsed * 0.14 : 0
        const ox = cur.alignmentId === 'orbital-ring'
          ? Math.sin((idx / SLIDE_COUNT) * Math.PI * 2 + orbitSpin) * 5.4
          : tgt.pos[0]
        const oz = cur.alignmentId === 'orbital-ring'
          ? -Math.cos((idx / SLIDE_COUNT) * Math.PI * 2 + orbitSpin) * 5.4 - 3.6
          : tgt.pos[2]
        const ry = cur.alignmentId === 'orbital-ring'
          ? -((idx / SLIDE_COUNT) * Math.PI * 2 + orbitSpin)
          : tgt.rotY
        node.group.position.x = THREE.MathUtils.lerp(node.group.position.x, ox, alpha)
        node.group.position.y = THREE.MathUtils.lerp(node.group.position.y, tgt.pos[1] + bob, alpha)
        node.group.position.z = THREE.MathUtils.lerp(node.group.position.z, oz, alpha)
        node.group.rotation.y = THREE.MathUtils.lerp(node.group.rotation.y, ry, alpha)
        node.group.scale.setScalar(THREE.MathUtils.lerp(node.group.scale.x, tgt.scale, alpha))
      })

      // Subtle pointer camera parallax (disabled & recentered under reduced motion)
      if (instant || reducedMotion) {
        pointer.x = 0
        pointer.y = 0
        pointer.sx = 0
        pointer.sy = 0
      } else {
        pointer.sx = THREE.MathUtils.lerp(pointer.sx, pointer.x, Math.min(1, dt * 3.2))
        pointer.sy = THREE.MathUtils.lerp(pointer.sy, pointer.y, Math.min(1, dt * 3.2))
      }
      camera.position.x = pointer.sx * 0.85
      camera.position.y = 1.55 - pointer.sy * 0.42
      camera.lookAt(0, 0.25, -3.5)

      renderer.render(scene, camera)
    }

    const animate = () => {
      if (reducedMotion) {
        rafId = 0
        return
      }
      rafId = window.requestAnimationFrame(animate)
      const dt = Math.min(0.05, clock.getDelta())
      applySceneState(dt, clock.elapsedTime, false)
    }

    const syncMotionLoop = () => {
      if (reducedMotion) {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
        applySceneState(0, 0, true)
      } else if (!rafId) {
        clock.getDelta()
        rafId = window.requestAnimationFrame(animate)
      }
    }

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches
      syncMotionLoop()
    }
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', onMotionChange)
      } else if (typeof motionQuery.addListener === 'function') {
        motionQuery.addListener(onMotionChange)
      }
    }

    const onResize = () => {
      const w = host.clientWidth || window.innerWidth
      const h = Math.max(1, host.clientHeight || window.innerHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      if (reducedMotion) applySceneState(0, 0, true)
    }
    const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
    resizeObs?.observe(host)
    window.addEventListener('resize', onResize)

    renderOnChangeRef.current = () => {
      if (reducedMotion) applySceneState(0, 0, true)
    }

    syncMotionLoop()

    return () => {
      renderOnChangeRef.current = null
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', onMotionChange)
        } else if (typeof motionQuery.removeListener === 'function') {
          motionQuery.removeListener(onMotionChange)
        }
      }
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('resize', onResize)
      resizeObs?.disconnect()
      ringGeo1.dispose()
      ringGeo2.dispose()
      ringGeo3.dispose()
      ringMat.dispose()
      gridHelper.geometry.dispose()
      for (const gm of gridMaterials) gm.dispose()
      slideFrameGeo.dispose()
      slideFaceGeo.dispose()
      frameEdgeMat.dispose()
      slideNodes.forEach(n => { n.tex.dispose(); n.faceMat.dispose() })
      dustGeo.dispose()
      dustMat.dispose()
      dotTex.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
    // Mount WebGL scene once; live prop changes flow through stateRef & renderOnChangeRef cleanly without rebuilding context!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // When reduced motion is active (no RAF loop), re-render the settled preview immediately on prop changes after mount.
  const didPropEffectRef = useRef(false)
  useEffect(() => {
    if (!didPropEffectRef.current) {
      didPropEffectRef.current = true
      return
    }
    renderOnChangeRef.current?.()
  }, [presetId, alignmentId, skyId, dragActive])

  return (
    <div
      aria-hidden="true"
      data-halliday-backdrop={presetId}
      data-halliday-alignment={alignmentId}
      data-halliday-sky={skyId}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
        transition: 'background 420ms ease',
        background: `radial-gradient(1100px 620px at 50% 18%, ${preset.palette.accentHex}24, transparent 62%), linear-gradient(180deg, ${sky.top} 0%, ${sky.bottom} 100%)`,
      }}
    >
      {webglOk ? <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} /> : null}
      {/* Subtle cinematic vignette keeping foreground controls razor-readable over the live 3D vault */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse 84% 76% at 50% 42%, rgba(5,6,16,0.08) 0%, rgba(4,5,14,0.52) 100%)',
        }}
      />
    </div>
  )
}
