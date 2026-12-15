import * as THREE from 'three'
import { makeInfiniteTubeTexture } from '../wormhole/wormhole-scene'
import type { TravelOutcome } from '../world-travel'

export const VR_WORMHOLE_FADE_SECONDS = 0.26
const ARRIVAL_SECONDS = 0.46
const RING_COUNT = 8
const RING_NEAR = 3.6
const RING_SPAN = 13
const RING_TINT = new THREE.Color('#a5d9ef')
const ease = (value: number) => THREE.MathUtils.smoothstep(value, 0, 1)

export async function waitForVrWormholeFrame<T>(frame: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<undefined>(resolve => { timeout = setTimeout(() => resolve(undefined), timeoutMs) })
  try {
    return await Promise.race([frame, timedOut])
  } finally {
    clearTimeout(timeout)
  }
}

// Anchor the tunnel at departure. The rings move along its axis, independently of the tracked camera.
export function createVrWormhole(scene: THREE.Scene, origin: THREE.Vector3, yaw: number, reducedMotion: boolean, destination: string) {
  const root = new THREE.Group()
  root.name = 'Oasis VR wormhole'
  root.position.copy(origin)
  root.rotation.y = yaw
  const veil = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 16), new THREE.MeshBasicMaterial({
    color: 0x080814, side: THREE.BackSide, transparent: true, opacity: 0,
    depthTest: false, depthWrite: false, toneMapped: false,
  }))
  veil.renderOrder = 1000
  root.add(veil)

  // Keep the peripheral grid steady. The smaller rings carry the forward motion in the center.
  const texture = reducedMotion ? null : makeInfiniteTubeTexture()
  const tube = texture && new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 20, 32, 1, true), new THREE.MeshBasicMaterial({
    map: texture, side: THREE.BackSide, transparent: true, opacity: 0,
    depthTest: false, depthWrite: false, toneMapped: false,
  }))
  if (tube && texture) {
    texture.repeat.set(2, 8)
    tube.position.z = -5
    tube.rotation.x = Math.PI / 2
    tube.renderOrder = 1001
    root.add(tube)
  }

  const ringGeometry = reducedMotion ? null : new THREE.RingGeometry(1.13, 1.21, 48)
  const hoops = ringGeometry && new THREE.InstancedMesh(ringGeometry, new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false,
  }), RING_COUNT)
  const exit = ringGeometry && new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({
    color: 0xb9e8ef, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false,
  }))
  if (hoops && exit) {
    hoops.name = 'Oasis VR wormhole rings'
    hoops.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    hoops.frustumCulled = false
    hoops.renderOrder = 1002
    hoops.visible = false
    exit.name = 'Oasis VR wormhole exit'
    exit.position.z = -9
    exit.renderOrder = 1003
    exit.visible = false
    root.add(hoops, exit)
  }

  const statusCanvas = document.createElement('canvas')
  statusCanvas.width = 640
  statusCanvas.height = 112
  const statusContext = statusCanvas.getContext('2d')
  const statusTexture = new THREE.CanvasTexture(statusCanvas)
  statusTexture.colorSpace = THREE.SRGBColorSpace
  const status = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 1.46 * 112 / 640), new THREE.MeshBasicMaterial({
    map: statusTexture, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false,
  }))
  status.position.set(0, -0.5, -3.2)
  status.renderOrder = 1004
  root.add(status)
  const cue = (label: string, stage: number) => {
    if (!statusContext) return
    const ctx = statusContext
    ctx.clearRect(0, 0, statusCanvas.width, statusCanvas.height)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '500 40px system-ui, sans-serif'
    ctx.fillStyle = '#ecf5fa'
    ctx.fillText(label, statusCanvas.width / 2, 45, statusCanvas.width - 32)
    for (let index = 0; index < 3; index++) {
      ctx.fillStyle = index < stage ? '#a5d9ef' : '#405166'
      ctx.fillRect(264 + index * 40, 85, 32, 4)
    }
    statusTexture.needsUpdate = true
  }
  cue('Entering wormhole', 1)
  scene.add(root)

  let cover = 0
  let elapsed = 0
  let distance = 0
  let arrivalAge: number | null = null
  let revealing = false
  let disposed = false
  let resolveCovered: (visible: boolean) => void = () => {}
  const covered = new Promise<boolean>(resolve => { resolveCovered = resolve })
  let exitReady: (() => void) | null = null
  const ringMatrix = new THREE.Matrix4()
  const ringColor = new THREE.Color()

  function moveRings(dt: number, opacity: number) {
    if (!hoops || !exit) return
    const arrival = arrivalAge === null ? 0 : Math.min(1, arrivalAge / ARRIVAL_SECONDS)
    hoops.visible = !revealing && arrival < 1
    exit.visible = hoops.visible && arrivalAge !== null
    if (!hoops.visible) return

    const deceleration = 1 - ease(arrival)
    // Ease up to speed, then settle to a slower drift if the world is still loading.
    const speed = 0.9 + 5.5 * ease(elapsed / 0.52) * (1 - 0.74 * ease((elapsed - 1.4) / 0.85))
    distance = (distance + dt * speed * deceleration) % RING_SPAN
    for (let index = 0; index < RING_COUNT; index++) {
      const depth = (RING_SPAN + index * RING_SPAN / RING_COUNT - distance) % RING_SPAN
      const edgeFade = ease(depth / 1.8) * ease((RING_SPAN - depth) / 3)
      hoops.setMatrixAt(index, ringMatrix.makeTranslation(0, 0, -RING_NEAR - depth))
      hoops.setColorAt(index, ringColor.copy(RING_TINT).multiplyScalar(0.52 * opacity * edgeFade * deceleration))
    }
    hoops.instanceMatrix.needsUpdate = true
    hoops.instanceColor!.needsUpdate = true
    exit.scale.setScalar(0.5 + 0.85 * ease(arrival))
    exit.material.opacity = 0.62 * ease(arrival / 0.27) * (1 - ease((arrival - 0.58) / 0.42))
  }

  const dispose = () => {
    if (disposed) return
    disposed = true
    resolveCovered(false)
    exitReady?.()
    scene.remove(root)
    veil.geometry.dispose()
    veil.material.dispose()
    tube?.geometry.dispose()
    tube?.material.dispose()
    texture?.dispose()
    ringGeometry?.dispose()
    hoops?.material.dispose()
    hoops?.dispose()
    exit?.material.dispose()
    status.geometry.dispose()
    status.material.dispose()
    statusTexture.dispose()
  }

  return {
    covered,
    loading() { cue(`Loading ${destination}`, 2) },
    arrive() {
      if (disposed) return Promise.resolve()
      cue(`Arriving in ${destination}`, 3)
      if (reducedMotion) return Promise.resolve()
      arrivalAge = 0
      return new Promise<void>(resolve => { exitReady = resolve })
    },
    // Called with a fresh tracked frame. Wait one more frame after opacity reaches one
    // so the cover has already been submitted before the store starts replacing the world.
    frame(delta: number) {
      if (disposed) return false
      const dt = Math.min(0.05, Math.max(0, delta))
      const step = dt / VR_WORMHOLE_FADE_SECONDS
      if (!revealing && cover === 1) resolveCovered(true)
      if (arrivalAge !== null) {
        // Submit the last dark frame before moving the rig to the destination.
        if (arrivalAge === ARRIVAL_SECONDS) { exitReady?.(); exitReady = null }
        arrivalAge = Math.min(ARRIVAL_SECONDS, arrivalAge + dt)
      }
      cover = revealing ? Math.max(0, cover - step) : Math.min(1, cover + step)
      if (revealing && cover === 0) { dispose(); return false }
      elapsed += dt
      const opacity = ease(cover)
      veil.material.opacity = opacity
      if (tube) tube.material.opacity = revealing ? 0 : opacity * 0.25 * (1 - ease((arrivalAge ?? 0) / ARRIVAL_SECONDS))
      status.material.opacity = opacity
      moveRings(dt, opacity)
      return true
    },
    reveal(origin: THREE.Vector3, yaw: number, outcome: TravelOutcome | 'skipped') {
      if (disposed) return
      if (outcome !== 'arrived') {
        cue(outcome === 'failed' ? 'World travel failed' : outcome === 'timeout' ? 'World load timed out' : 'Travel interrupted', 2)
      }
      root.position.copy(origin)
      root.rotation.y = yaw
      revealing = true
    },
    dispose,
  }
}
