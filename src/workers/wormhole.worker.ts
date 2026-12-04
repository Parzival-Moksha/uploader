// ░▒▓ WORMHOLE WORKER — draws the tunnel on its own thread (Perf, 3 Dec) ▓▒░
// The page hands over an OffscreenCanvas; this worker builds the chosen variant (src/lib/wormhole/wormhole-scene.ts)
// and draws it on its own frame loop and clock. The browser shows its frames even while the page's main thread is
// frozen building the next world, so the tunnel no longer stutters with the load (the owner, 3 Dec).

import * as THREE from 'three'
import { setupWormhole, type Variant, type WormholeOptions } from '../lib/wormhole/wormhole-scene'

type Message =
  | { type: 'start'; canvas: OffscreenCanvas; width: number; height: number; dpr: number; fps: number; options: WormholeOptions }
  | { type: 'resize'; width: number; height: number }
  | { type: 'stop' }

// The worker's global, typed by hand (the project compiles with the page's DOM types, not the webworker lib).
interface WorkerScope {
  onmessage: ((event: MessageEvent<Message>) => void) | null
  postMessage: (message: { type: 'ready' } | { type: 'error'; message: string }) => void
  requestAnimationFrame?: (fn: () => void) => number
  cancelAnimationFrame?: (id: number) => void
}
const scope = self as unknown as WorkerScope
let renderer: THREE.WebGLRenderer | null = null
let camera: THREE.PerspectiveCamera | null = null
let scene: THREE.Scene | null = null
let variant: Variant | null = null
let frame = 0
let running = false

// Workers have requestAnimationFrame for OffscreenCanvas in Chromium; elsewhere a 60 a second timer.
const nextFrame = (fn: () => void): number =>
  typeof scope.requestAnimationFrame === 'function' ? scope.requestAnimationFrame(fn) : (setTimeout(fn, 16) as unknown as number)
const cancelFrame = (id: number) => {
  if (typeof scope.cancelAnimationFrame === 'function') scope.cancelAnimationFrame(id)
  else clearTimeout(id)
}

function stop() {
  running = false
  cancelFrame(frame)
  variant?.dispose()
  renderer?.dispose()
  variant = null; renderer = null; scene = null; camera = null
}

scope.onmessage = (event: MessageEvent<Message>) => {
  const msg = event.data
  if (msg.type === 'start') {
    stop()
    // The page waits for 'ready' (after the first frame) or 'error' and draws the wormhole itself otherwise (Merge Goat,
    // 3 Dec: Safari 16.4-16.x hands over an OffscreenCanvas but has no WebGL on it; a lost GPU throws too).
    try {
    scene = new THREE.Scene()
    camera = new THREE.PerspectiveCamera(75, msg.width / Math.max(1, msg.height), 0.1, 1000)
    camera.position.set(0, 0, 0)
    renderer = new THREE.WebGLRenderer({ canvas: msg.canvas as unknown as HTMLCanvasElement, antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(msg.dpr, 2))
    renderer.setSize(msg.width, msg.height, false)
    renderer.setClearColor(0x000000, 1)
    variant = setupWormhole(scene, camera, msg.options)
    running = true
    const start = performance.now()
    let last = start
    // At most msg.fps frames a second (the page's cap, never above 60): uncapped it drew ~205 a second, competing with
    // the next world's warm-up the tunnel waits on (Merge Goat, 3 Dec). Phase kept, a frame may come 2 ms early.
    const interval = 1000 / Math.max(1, msg.fps)
    let due = start
    let readySent = false
    // Its own frames, once a second, for the trip probe (the page's thread cannot see a worker's draws):
    // "[wormhole-worker] frames N, longest M ms, over 50 ms K".
    let windowStart = start, frames = 0, longest = 0, slow = 0
    const animate = () => {
      if (!running || !renderer || !scene || !camera || !variant) return
      const now = performance.now()
      if (now < due - 2) { frame = nextFrame(animate); return }
      due = now - due > interval * 2 ? now + interval : due + interval
      const gap = now - last
      frames += 1; longest = Math.max(longest, gap); if (gap > 50) slow += 1
      if (now - windowStart >= 1000) {
        console.info(`[wormhole-worker] frames ${frames}, longest ${Math.round(longest)} ms, over 50 ms ${slow}`)
        windowStart = now; frames = 0; longest = 0; slow = 0
      }
      variant.update((now - start) / 1000, Math.min(0.05, (now - last) / 1000))
      last = now
      renderer.render(scene, camera)
      if (!readySent) { readySent = true; scope.postMessage({ type: 'ready' }) }
      frame = nextFrame(animate)
    }
    animate()
    } catch (error) {
      stop()
      scope.postMessage({ type: 'error', message: String((error as Error)?.message || error).slice(0, 200) })
    }
  } else if (msg.type === 'resize' && renderer && camera) {
    camera.aspect = msg.width / Math.max(1, msg.height)
    camera.updateProjectionMatrix()
    renderer.setSize(msg.width, msg.height, false)
  } else if (msg.type === 'stop') {
    stop()
  }
}
