'use client'

// The body you wear, turning in the Character menu (the owner, 26 Nov: "the gamer wants to see the literal character,
// the VRM rotating, like in a cool game... people can pick it up and rotate it with the mouse. A showcase window, the
// one that we have for the avatar selector, but smaller."). Owned by Hipster.
//
// Its own small canvas: the body loads here with its own loader (not drei's cached useLoader), so the showcase never
// takes the model the world is drawing. It walks on the spot (the idle if the walk cannot be made), turns slowly, and a drag turns it by hand (the slow turn
// resumes a moment after). No zoom, no pan: a showcase, not an editor.

import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm'
import { createHumanoidVRM, disposeHumanoidVRM } from '@/lib/forge/glb-humanoid-vrm'
import { isUALAnimation, loadAnimationClip, retargetClipForVRM, retargetUALClipForVRM } from '@/lib/forge/animation-library'
import { buildAuthoredClip, isAuthoredClip } from '@/lib/forge/authored-clips'
import { currentGaitClip } from '@/lib/forge/locomotion-set'
import { applyNaturalFallbackPose } from '@/lib/forge/avatar-thumb-framing'

/** Slightly to the right and above, as in the avatar gallery. */
const VIEW = new THREE.Vector3(0.3, 0.18, 1).normalize()

/** The clip the showcase plays: the player's own walk (their gait pick, else the free walk every install has), the
 *  idle when that cannot be made for this body. The owner, 15 Dec: the turning body should walk, not stand. */
export async function showcaseClipFor(vrm: VRM, url: string): Promise<THREE.AnimationClip | null> {
  for (const id of [currentGaitClip('walk'), 'idle']) {
    try {
      if (isAuthoredClip(id)) return buildAuthoredClip(id, vrm)
      const clip = await loadAnimationClip(id)
      if (!clip) continue
      const retargeted = isUALAnimation(id) ? retargetUALClipForVRM(clip, vrm, `showcase::${url}::${id}`) : retargetClipForVRM(clip, vrm, `showcase::${url}::${id}`)
      if (retargeted.tracks.length > 0) return retargeted
    } catch { /* the next one */ }
  }
  return null
}

/** How far the camera stands: the body's height decides in a tall window; in a narrow one its TURNING width does, the
 *  farthest any part (an arm out in the rest pose) swings from the turn axis, measured from the body as it is on screen
 *  (Merge Kid, 13 Dec: a fixed fraction of the height clipped wide bodies). A part at the turn's near point is `radius` closer
 *  to the camera, so it needs radius / tan(half view width) plus the radius itself. */
export function showcaseDistance(bodyHeight: number, radius: number, fovDeg: number, aspect: number): number {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const byHeight = (bodyHeight / 2) / tanHalf / 0.9
  const byWidth = (radius / (tanHalf * Math.max(0.1, aspect)) + radius) / 0.95
  return Math.max(byHeight, byWidth)
}

/** The farthest horizontal reach from the origin (the turn axis) of the body as posed now. */
export function turnRadius(group: THREE.Object3D): number {
  group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(group, true)
  const rx = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
  const rz = Math.max(Math.abs(box.min.z), Math.abs(box.max.z))
  return Math.hypot(rx, rz)
}

function Body({ url, onReady, onFail }: { url: string; onReady: () => void; onFail: () => void }) {
  const { camera, size: viewSize } = useThree() as unknown as { camera: THREE.PerspectiveCamera; size: { width: number; height: number } }
  const bodyFit = useRef<{ height: number; radius: number } | null>(null)
  const refit = (aspect: number) => {
    const fit = bodyFit.current
    if (!fit) return
    camera.position.copy(VIEW).multiplyScalar(showcaseDistance(fit.height, fit.radius, camera.fov, aspect))
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
  }
  const [root, setRoot] = useState<THREE.Group | null>(null)
  const vrmRef = useRef<VRM | null>(null)
  const mixerRef = useRef<THREE.AnimationMixer | null>(null)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const onFailRef = useRef(onFail)
  onFailRef.current = onFail

  useEffect(() => {
    let cancelled = false
    let sourceScene: THREE.Object3D | null = null
    let createdGlbVrm: VRM | null = null
    const loader = new GLTFLoader()
    loader.register(parser => new VRMLoaderPlugin(parser))
    loader.loadAsync(url).then(async gltf => {
      if (cancelled) { VRMUtils.deepDispose(gltf.scene); return }
      sourceScene = gltf.scene
      const nativeVrm = gltf.userData.vrm as VRM | undefined
      createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, url.split('/').pop())
      const vrm = nativeVrm ?? createdGlbVrm ?? undefined
      const loaded = vrm ? vrm.scene : gltf.scene
      if (vrm) {
        VRMUtils.rotateVRM0(vrm)
        // Drop arms to a natural relaxed pose BEFORE the first frame so the body never stands
        // like a T-pose scarecrow while the walk/idle animation pack waits for worldWalkable().
        applyNaturalFallbackPose(vrm)
        vrm.update(0)
      }
      const group = new THREE.Group()
      group.add(loaded)
      const updateSkeletons = () => {
        group.updateMatrixWorld(true)
        group.traverse(obj => {
          const skinned = obj as THREE.SkinnedMesh
          if (skinned.isSkinnedMesh) skinned.skeleton?.update()
        })
      }
      const mixer = vrm ? new THREE.AnimationMixer(vrm.scene) : null
      if (vrm) vrmRef.current = vrm
      if (mixer) mixerRef.current = mixer

      const applyClip = (clip: THREE.AnimationClip | null) => {
        if (!clip || !vrm || !mixer || cancelled || mixerRef.current !== mixer) return false
        mixer.clipAction(clip).play()
        mixer.update(0)
        vrm.update(0)
        updateSkeletons()
        return true
      }

      // If the clip is already cached (fast), pose into the live walk/idle before showing frame 0.
      const clipPromise = vrm ? showcaseClipFor(vrm, url).catch(() => null) : Promise.resolve(null)
      const quickClip = vrm
        ? await new Promise<THREE.AnimationClip | null>(resolve => {
          const timer = window.setTimeout(() => resolve(null), 80)
          void clipPromise.then(clip => { window.clearTimeout(timer); resolve(clip) })
        })
        : null
      if (cancelled) return
      const appliedEarly = applyClip(quickClip)

      updateSkeletons()
      // The body's middle at the origin; the camera fits its height (arms already relaxed/posed, never T-pose).
      const box = new THREE.Box3().setFromObject(group, true)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      loaded.position.sub(center)
      bodyFit.current = { height: size.y, radius: turnRadius(group) }
      refit(camera.aspect)
      setRoot(group)
      onReadyRef.current()

      if (vrm && !appliedEarly) {
        const laterClip = await clipPromise
        if (applyClip(laterClip) && bodyFit.current) {
          bodyFit.current = { height: bodyFit.current.height, radius: turnRadius(group) }
          refit(camera.aspect)
        }
      }
    }).catch(err => {
      console.warn('[BodyShowcase] the body did not load:', err)
      if (!cancelled) onFailRef.current()
    })
    return () => {
      cancelled = true
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      vrmRef.current = null
      if (createdGlbVrm) disposeHumanoidVRM(createdGlbVrm)
      if (sourceScene) VRMUtils.deepDispose(sourceScene)
    }
  }, [url, camera])

  // The window changed shape (the menu resized, a phone turned): stand at the distance that fits it now.
  useEffect(() => {
    if (!bodyFit.current || viewSize.height === 0) return
    refit(viewSize.width / viewSize.height)
  }, [viewSize.width, viewSize.height, camera]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, delta) => {
    mixerRef.current?.update(delta)
    vrmRef.current?.update(delta)
  })

  return root ? <primitive object={root} /> : null
}

/**
 * Decide whether a single-finger touch drag on the 3D body showcase is a vertical page scroll
 * or a horizontal body turn. Vertical (or diagonal-vertical) movement ALWAYS scrolls the page;
 * only a clearly horizontal drag turns the body.
 */
export function classifyShowcaseTouchGesture(dx: number, dy: number): 'pending' | 'scroll' | 'turn' {
  if (Math.hypot(dx, dy) < 8) return 'pending'
  return Math.abs(dx) > Math.abs(dy) ? 'turn' : 'scroll'
}

/** A drag turns it; let go and the slow turn comes back after a moment. On touch screens, vertical swipes ALWAYS scroll the page and only horizontal swipes turn the body. */
function TurnControls() {
  const { camera, gl, events } = useThree()
  const controls = useRef<React.ElementRef<typeof OrbitControls>>(null)
  const resumeAt = useRef(0)
  useFrame(() => {
    const c = controls.current
    if (c && !c.autoRotate && performance.now() > resumeAt.current) c.autoRotate = true
  })

  useEffect(() => {
    // drei's OrbitControls connects to events.connected (the R3F wrapper div), NOT gl.domElement,
    // and sets its style.touchAction = 'none', which swallows vertical swipes on every phone.
    // Force pan-y across the entire chain from the canvas up to [data-character-showcase] and
    // intercept touch pointers on that same target element before OrbitControls sees them.
    const canvasEl = gl.domElement
    const targetEl = (events.connected as HTMLElement | undefined) || canvasEl
    const forcePanY = () => {
      let node: HTMLElement | null = canvasEl
      while (node) {
        node.style.touchAction = 'pan-y'
        if (node.hasAttribute('data-character-showcase')) break
        node = node.parentElement
      }
      targetEl.style.touchAction = 'pan-y'
    }
    forcePanY()

    let active: { id: number; startX: number; startY: number; lastX: number; mode: 'pending' | 'scroll' | 'turn' } | null = null
    const axisY = new THREE.Vector3(0, 1, 0)

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return
      forcePanY()
      // Keep OrbitControls off touch pointers so it never calls setPointerCapture or tilts on vertical swipes.
      event.stopImmediatePropagation()
      active = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, mode: 'pending' }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.id) return
      event.stopImmediatePropagation()
      if (active.mode === 'scroll') return
      if (active.mode === 'pending') {
        const next = classifyShowcaseTouchGesture(event.clientX - active.startX, event.clientY - active.startY)
        if (next === 'pending') return
        active.mode = next
        if (next === 'scroll') return
        if (controls.current) controls.current.autoRotate = false
        resumeAt.current = Number.POSITIVE_INFINITY
      }
      const dx = event.clientX - active.lastX
      active.lastX = event.clientX
      if (dx !== 0) {
        const target = controls.current?.target ?? new THREE.Vector3(0, 0, 0)
        camera.position.sub(target).applyAxisAngle(axisY, -dx * 0.011).add(target)
        camera.lookAt(target)
        controls.current?.update()
        canvasEl.dataset.turnAngle = String(Math.round((Math.atan2(camera.position.x - target.x, camera.position.z - target.z) * 180) / Math.PI))
      }
    }

    const finish = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.id) return
      if (active.mode === 'turn') resumeAt.current = performance.now() + 2500
      active = null
    }

    targetEl.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', finish, true)
    window.addEventListener('pointercancel', finish, true)
    return () => {
      targetEl.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', finish, true)
      window.removeEventListener('pointercancel', finish, true)
    }
  }, [camera, gl, events.connected])

  return (
    <OrbitControls
      ref={controls}
      enableZoom={false}
      enablePan={false}
      autoRotate
      autoRotateSpeed={1.6}
      rotateSpeed={0.8}
      // All the way round (a full turn sideways) and straight up to straight down (the owner's playtest, 14 Dec): the polar angle runs
      // from the top pole (0) to the bottom pole (pi), which is 90 degrees either side of level.
      minPolarAngle={0}
      maxPolarAngle={Math.PI}
      minAzimuthAngle={-Infinity}
      maxAzimuthAngle={Infinity}
      onStart={() => { if (controls.current) controls.current.autoRotate = false; resumeAt.current = Number.POSITIVE_INFINITY }}
      onEnd={() => { resumeAt.current = performance.now() + 2500 }}
    />
  )
}

export function BodyShowcase({ active = true, url, className }: { active?: boolean; url: string; className?: string }) {
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    // Vertical touch swipes ALWAYS scroll the menu behind this preview (touch-action: pan-y); only sideways swipes turn the body.
    <div className={`relative cursor-grab overflow-hidden active:cursor-grabbing ${className ?? ''}`} data-character-showcase title="Swipe sideways to turn" style={{ touchAction: 'pan-y' }}>
      <style>{'[data-character-showcase], [data-character-showcase] div, [data-character-showcase] canvas { touch-action: pan-y !important; }'}</style>
      {/* A soft pool of light under the body, behind the canvas. */}
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse 60% 42% at 50% 62%, rgba(245,201,106,0.16), rgba(0,0,0,0) 70%)' }} />
      <Canvas
        frameloop={active ? 'always' : 'never'}
        className="!absolute inset-0"
        dpr={[1, 2]}
        camera={{ fov: 28, near: 0.05, far: 50 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        style={{ opacity: ready ? 1 : 0, transition: 'opacity 400ms ease-out', touchAction: 'pan-y' }}
      >
        <ambientLight intensity={1.1} color="#b8b2d0" />
        <directionalLight position={[2.5, 3.5, 4]} intensity={2.1} />
        <directionalLight position={[-3, 2.5, -2.5]} intensity={1.2} color="#ffc47a" />
        <Suspense fallback={null}>
          <Body url={url} onReady={() => setReady(true)} onFail={() => setFailed(true)} />
        </Suspense>
        <TurnControls />
      </Canvas>
      {!ready && <div className="kit-label absolute inset-x-0 bottom-3 text-center opacity-60">{failed ? 'Your body could not be shown here.' : 'Bringing your body…'}</div>}
    </div>
  )
}
