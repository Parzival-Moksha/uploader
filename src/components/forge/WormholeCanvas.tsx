'use client'

// ░▒▓ WORMHOLE CANVAS ▓▒░
// Standalone WebGL fullscreen overlay for portal-transition tunnel effects.
// Lives outside the main R3F Canvas so it can't break world rendering.
// Four variants, all GPU-cheap, all share one Three.js context per mount:
//
//   bobbyroe-wormhole — noise-displaced cylinder rendered as Points
//                       (https://github.com/bobbyroe/wormhole-effect)
//   infinite-tubes    — TubeGeometry along a CatmullRom curve, scrolling texture
//                       (Codrops 2017, https://tympanus.net/codrops/2017/05/09/infinite-tubes-with-three-js/)
//   wormhole-extreme  — Stripped from rainner/wormhole-extreme: a conical
//                       backfaced cylinder with an additive scrolling texture
//   tsl-vortex        — Fullscreen GLSL fragment shader (procedural vortex,
//                       Codrops Mar 2025 vibe)
//
// Each variant exposes the same per-frame update interface and is hot-swappable
// without restarting the canvas — but variants currently re-mount on prop change.

// Since 3 Dec (Perf) the variants live in src/lib/wormhole/wormhole-scene.ts and are drawn by a worker on an
// OffscreenCanvas (src/workers/wormhole.worker.ts), so the tunnel keeps moving while the page's main thread is frozen
// building the next world. A browser without OffscreenCanvas or workers draws them here, as before.

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { setupWormhole, type WormholeCanvasProps, type WormholeOptions } from '../../lib/wormhole/wormhole-scene'
import { currentFrameCapFps } from './FrameCap'

export type { WormholeVariant, WormholeCanvasProps } from '../../lib/wormhole/wormhole-scene'

function canUseWorker(canvas: HTMLCanvasElement): boolean {
  return typeof Worker !== 'undefined' && typeof canvas.transferControlToOffscreen === 'function'
}

export function WormholeCanvas({
  variant,
  intensity = 1,
  speed = 1,
  hue = 0.55,
  noiseAmp = 0.5,
  radius = 3,
  bob = 1.5,
}: WormholeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const size = () => ({ w: container.clientWidth || window.innerWidth, h: container.clientHeight || window.innerHeight })
    const options: WormholeOptions = { variant, intensity, speed, hue, noiseAmp, radius, bob }
    const canvas = document.createElement('canvas')
    // Both canvases fill the box and overlap: the worker's behind, the page's on top until the hand-over.
    const fill = (el: HTMLCanvasElement) => Object.assign(el.style, { position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', display: 'block' })
    fill(canvas)
    container.appendChild(canvas)

    // On the page: the wormhole drawn here, as before. Returns its cleanup.
    const drawOnPage = (): (() => void) => {
      const { w, h } = size()
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 1000)
      camera.position.set(0, 0, 0)
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(w, h)
      renderer.setClearColor(0x000000, 1)
      fill(renderer.domElement)
      container.appendChild(renderer.domElement)
      const v = setupWormhole(scene, camera, options)
      let raf = 0
      let lastMs = performance.now()
      const startMs = lastMs
      const animate = () => {
        const nowMs = performance.now()
        v.update((nowMs - startMs) / 1000, Math.min(0.05, (nowMs - lastMs) / 1000))
        lastMs = nowMs
        renderer.render(scene, camera)
        raf = requestAnimationFrame(animate)
      }
      animate()
      const onResize = () => {
        const s2 = size()
        camera.aspect = s2.w / s2.h
        camera.updateProjectionMatrix()
        renderer.setSize(s2.w, s2.h)
      }
      window.addEventListener('resize', onResize)
      return () => {
        window.removeEventListener('resize', onResize)
        cancelAnimationFrame(raf)
        v.dispose()
        renderer.dispose()
        if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement)
      }
    }

    // The page draws the wormhole at once; when the browser can, a worker warms up on a hidden canvas behind it, and on
    // its first frame ('ready') the page stops and the worker's canvas shows: from then on the tunnel moves on its own
    // thread while the page builds the next world. On 'error' or a crash the worker is dropped and the page keeps
    // drawing (Merge Goat, 3 Dec: Safari 16.4-16.x has no WebGL on an OffscreenCanvas). No fixed wait: a first wait of
    // 500 ms ran out on the rig before the worker's first frame, so the page drew it all along (Perf, 3 Dec).
    let pageCleanup: (() => void) | null = null
    let workerCleanup: (() => void) | null = null
    let disposed = false
    const stopPage = () => { pageCleanup?.(); pageCleanup = null }
    if (canUseWorker(canvas)) {
      let worker: Worker | null = null
      const onResize = () => { const s2 = size(); worker?.postMessage({ type: 'resize', width: s2.w, height: s2.h }) }
      const endWorker = () => {
        window.removeEventListener('resize', onResize)
        worker?.postMessage({ type: 'stop' })
        worker?.terminate()
        worker = null
        if (canvas.parentNode === container) container.removeChild(canvas)
      }
      // Dropping the worker: if it had already taken over, the page draws again (Merge Goat, 3 Dec: a later crash
      // would otherwise leave the rest of the trip black).
      const dropWorker = () => { endWorker(); if (!disposed && !pageCleanup) pageCleanup = drawOnPage() }
      canvas.style.visibility = 'hidden'
      try {
        const { w, h } = size()
        const offscreen = canvas.transferControlToOffscreen()
        worker = new Worker(new URL('../../workers/wormhole.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (event: MessageEvent<{ type: string; message?: string }>) => {
          if (disposed) return
          if (event.data?.type === 'ready') { canvas.style.visibility = 'visible'; stopPage() }
          else if (event.data?.type === 'error') { console.warn('[wormhole] the worker could not draw (' + (event.data.message || '?') + '): drawn on the page'); dropWorker() }
        }
        worker.onerror = event => { event.preventDefault(); if (disposed) return; console.warn('[wormhole] the worker failed (' + (event.message || '?') + '): drawn on the page'); dropWorker() }
        // The worker draws at most the page's frame cap, never above 60 (the tunnel lasts seconds; more only heats).
        const fps = Math.min(60, currentFrameCapFps() ?? 60)
        worker.postMessage({ type: 'start', canvas: offscreen, width: w, height: h, dpr: window.devicePixelRatio || 1, fps, options }, [offscreen])
        window.addEventListener('resize', onResize)
        workerCleanup = endWorker
      } catch (error) {
        console.warn('[wormhole] worker failed, drawn on the page', error)
        endWorker()
      }
    } else if (canvas.parentNode === container) {
      container.removeChild(canvas)
    }
    // Drawn on the page until (and unless) the worker takes over; on top of the hidden worker canvas.
    pageCleanup = drawOnPage()
    return () => {
      disposed = true
      stopPage()
      workerCleanup?.()
    }
  }, [variant, speed, hue, intensity, noiseAmp, radius, bob])

  return <div ref={containerRef} className="absolute inset-0 pointer-events-none" />
}
