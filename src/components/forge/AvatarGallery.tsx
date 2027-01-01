'use client'

import { Component, useState, useCallback, Suspense, useRef, useEffect, useMemo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { KitCloseButton, useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRM, VRMUtils } from '@pixiv/three-vrm'
import { createHumanoidVRM, disposeHumanoidVRM } from '@/lib/forge/glb-humanoid-vrm'
import { createThumbBatchRunner, previewReady, previewRequestFor, thumbIdsByAvatar, type PreviewRequest } from '@/lib/forge/avatar-gallery-helpers'
import { AVATAR_THUMB_STYLE } from '@/lib/avatar-thumb-version'
import {
  AVATAR_THUMB_BACKGROUND,
  AVATAR_THUMB_FOV,
  AVATAR_THUMB_SIZE,
  AVATAR_THUMB_VIEW_DIRECTION,
  applyNaturalFallbackPose,
  frameAvatarBox,
  measurePosedAvatarBox,
} from '@/lib/forge/avatar-thumb-framing'
import { ownLoad } from '@/lib/forge/owned-load'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import {
  extractModelStats,
  StudioBackdrop,
  useSharedBackdrop,
  DEFAULT_BACKDROP,
  type ModelStats,
} from './ModelPreview'
import { AGENT_AVATAR_CATALOG } from '@/lib/agent-avatar-catalog'
import { useUILayer } from '@/lib/input-manager'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import {
  ANIMATION_LIBRARY,
  ANIM_CATEGORIES,
  isUALAnimation,
  loadAnimationClip,
  retargetClipForVRM,
  retargetUALClipForVRM,
  type AnimCategory,
} from '@/lib/forge/animation-library'
import { buildAuthoredClip, isAuthoredClip } from '@/lib/forge/authored-clips'
import { currentGaitClip, GAIT_CHOICES, mixamoGaitsAvailable, setGaitPick, type GaitState } from '@/lib/forge/locomotion-set'
import { offeredClips } from '@/lib/forge/offered-clips'
import {
  createLipSyncController,
  resumeLipSyncContext,
  type LipSyncController,
} from '@/lib/lip-sync'
import { applyLivingFaceFrame } from '@/lib/forge/living-faces'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

// ═══════════════════════════════════════════════════════════════════════════════
// AVATAR SOURCE OF TRUTH
// ─═̷─═̷─ॐ─═̷─═̷─ catalog (typed) + runtime disk scan (drop-ins) ─═̷─═̷─ॐ─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

export interface AvatarEntry {
  id: string
  file: string
  name: string
  sizeBytes?: number
  url?: string
  source?: 'gallery' | 'conjured'
}

function avatarUrlOf(avatar: Pick<AvatarEntry, 'file' | 'url'>): string {
  return avatar.url || `/avatars/gallery/${avatar.file}`
}

function isSameAvatarUrl(currentAvatarUrl: string | null, avatar: AvatarEntry): boolean {
  if (!currentAvatarUrl) return false
  const clean = currentAvatarUrl.split(/[?#]/)[0]
  const target = avatarUrlOf(avatar)
  if (clean === target || (OASIS_BASE && clean === `${OASIS_BASE}${target}`)) return true
  if (avatar.source !== 'conjured' && clean.split('/').pop() === avatar.file) return true
  return false
}

const CATALOG_AVATARS: AvatarEntry[] = AGENT_AVATAR_CATALOG.map(a => ({
  id: a.id.replace(/^av_/, ''),
  file: a.path.split('/').pop() || '',
  name: a.name,
}))

/** The catalog plus what is on disk. After the disk scan resolves, catalog entries whose VRMs are not on disk
 *  (renamed, deleted) are hidden; before it resolves the full catalog shows, to avoid a flash. */
function mergeAvatarList(diskAvatars: readonly AvatarEntry[], diskScanCompleted: boolean): AvatarEntry[] {
  const diskGallery = diskAvatars.filter(d => d.source !== 'conjured')
  const diskConjured = diskAvatars.filter(d => d.source === 'conjured')
  const diskFiles = new Set(diskGallery.map(d => d.file))
  const diskByFile = new Map(diskGallery.map(d => [d.file, d]))
  const usableCatalog = diskScanCompleted ? CATALOG_AVATARS.filter(c => diskFiles.has(c.file)) : CATALOG_AVATARS
  const enrichedCatalog = usableCatalog.map(c => ({ ...c, sizeBytes: diskByFile.get(c.file)?.sizeBytes ?? c.sizeBytes }))
  const catalogFiles = new Set(usableCatalog.map(a => a.file))
  const galleryExtras = diskGallery.filter(d => !catalogFiles.has(d.file))
  return [...enrichedCatalog, ...galleryExtras, ...diskConjured]
}

/** A row the list may hold: a body with its id, file and name (a null, a number or a half row is no list). */
function isAvatarRow(row: unknown): row is AvatarEntry {
  if (!row || typeof row !== 'object') return false
  const r = row as Record<string, unknown>
  return typeof r.id === 'string' && r.id !== '' && typeof r.file === 'string' && r.file !== '' && typeof r.name === 'string'
    && (r.url === undefined || typeof r.url === 'string')
    && (r.sizeBytes === undefined || typeof r.sizeBytes === 'number')
    && (r.source === undefined || r.source === 'gallery' || r.source === 'conjured')
}

/** Where a bodies list stands: being read, read, or not readable (the list is what says which bodies are shipped). */
export type AvatarListStatus = 'loading' | 'ready' | 'failed'

/** The same bodies the Avatar Picker lists, with the thumbnail each has, for a grid that lives outside the picker
 *  (the Character menu on the deployed Oasis, the owner 15 Dec). Conjured ones last, as in the picker. Unlike the
 *  picker, nothing is listed until the disk list has been read: the catalog alone names bodies that are not shipped
 *  here, and a failed read must not pass for an empty (or a complete) list; it says so, and `retry` reads again
 *  (Merge Kid, 15 Dec). */
export function useAvatarList(): { avatars: AvatarEntry[]; thumbUrl: (avatar: AvatarEntry) => string | null; status: AvatarListStatus; retry: () => void } {
  const [diskAvatars, setDiskAvatars] = useState<AvatarEntry[]>([])
  const [status, setStatus] = useState<AvatarListStatus>('loading')
  const [thumbIds, setThumbIds] = useState<Set<string>>(new Set())
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setStatus('loading')
    // Thumbnails are only pictures: a missing list shows a placeholder, never an error.
    fetch(`${OASIS_BASE}/api/avatar-thumbs`).then(r => r.json()).then((ids: string[]) => { if (live && Array.isArray(ids)) setThumbIds(new Set(ids)) }).catch(() => {})
    fetch(`${OASIS_BASE}/api/avatars/list`)
      .then(r => { if (!r.ok) throw new Error(`avatars/list ${r.status}`); return r.json() })
      .then((entries: unknown) => {
        if (!live) return
        if (!Array.isArray(entries) || !entries.every(isAvatarRow)) throw new Error('avatars/list is not a list of bodies')
        setDiskAvatars(entries)
        setStatus('ready')
      })
      .catch(() => { if (live) setStatus('failed') })
    return () => { live = false }
  }, [attempt])
  const avatars = useMemo(() => (status === 'ready' ? mergeAvatarList(diskAvatars, true) : []), [diskAvatars, status])
  const thumbOf = useMemo(() => thumbIdsByAvatar(avatars, thumbIds), [avatars, thumbIds])
  const thumbUrl = useCallback((avatar: AvatarEntry) => {
    const id = thumbOf.get(avatar.id)
    return id ? `${OASIS_BASE}/avatars/gallery/thumbs/${id}.jpg?v=${THUMB_STYLE}` : null
  }, [thumbOf])
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  return { avatars, thumbUrl, status, retry }
}

export { avatarUrlOf, isSameAvatarUrl }

function formatVrmSize(sizeBytes: number | undefined): string {
  if (!Number.isFinite(sizeBytes)) return '-'
  const mb = Number(sizeBytes) / (1024 * 1024)
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB`
}

// ░▒▓ Hyperstition payload — the pre-baked voice line ▓▒░
// The owner, 29 Nov: "Drew and Paul are the same, so just keep Drew. Keep Drew, delete Clyde. Clyde sucks." Drew is the
// one that ships in the package (scripts/slim/cut.config.mjs); the other two files stay in the repository, unused.
const VOICE_LINE = 'Moksha, please help us find each other.'
const VOICE_TRACKS = [
  '/audio/moksha-2-drew.mp3',
] as const

// ═══════════════════════════════════════════════════════════════════════════════
// VRM PREVIEW — loads, fits, animates, lipsyncs
// ═══════════════════════════════════════════════════════════════════════════════

// ░▒▓ VRMPreview: the avatar, idle until a clip is picked, framed whole from a little above and to the side. ▓▒░
// Clips go through the retarget that fits them (the free packs' rig, Mixamo's, or a clip made in code), as in the
// worlds; before 25 Nov every clip went through Mixamo's, and the free packs' clips left the body in its T-pose.
// The pivot is the body's middle; a right drag moves it up and down (the face, the feet), the wheel zooms to it.

/** A dance waiting for the owner's rating (/api/dance-review): 1 to 5, 0 = no, null = not rated yet. */
interface ReviewClip { id: string; filename: string; label: string; rating: number | null }

/** Where the camera looks from: in front, a little to the right and above (the thumbnails use the same). */
const VIEW_DIRECTION = AVATAR_THUMB_VIEW_DIRECTION

/** The clip `animId` made for this body (null when it cannot be). */
async function clipForBody(animId: string, vrm: VRM, cacheKey: string): Promise<THREE.AnimationClip | null> {
  if (isAuthoredClip(animId)) return buildAuthoredClip(animId, vrm)
  const clip = await loadAnimationClip(animId)
  if (!clip) return null
  const retargeted = isUALAnimation(animId)
    ? retargetUALClipForVRM(clip, vrm, `${cacheKey}::${animId}`)
    : retargetClipForVRM(clip, vrm, `${cacheKey}::${animId}`)
  return retargeted.tracks.length > 0 ? retargeted : null
}

/** Camera distance at which a box of this height and width fills about 85% of the view. */
function fitDistance(camera: THREE.PerspectiveCamera, height: number, width: number): number {
  const vertical = THREE.MathUtils.degToRad(camera.fov) / 2
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect)
  return Math.max((height / 2) / Math.tan(vertical), (width / 2) / Math.tan(horizontal)) / 0.85
}

/** Isolates a broken VRM/GLB download or parse inside VRMPreview so the gallery and page stay usable. */
class PreviewErrorBoundary extends Component<
  { resetKey: string; onError: (error: Error) => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error)
  }

  componentDidUpdate(prevProps: { resetKey: string }): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.failed) {
      this.setState({ failed: false })
    }
  }

  render(): ReactNode {
    if (this.state.failed) return null
    return this.props.children
  }
}

/** A body's file fetched once ahead (a pointer resting on its card), so its preview starts from the browser's cache. */
const warmedBodies = new Set<string>()
function warmBody(url: string): void {
  if (warmedBodies.has(url) || warmedBodies.size > 24) return
  warmedBodies.add(url)
  fetch(url, { priority: 'low' } as RequestInit).then(r => r.arrayBuffer()).catch(() => { warmedBodies.delete(url) })
}

function VRMPreview({
  url,
  onStats,
  animationId,
  lipSyncController,
}: {
  url: string
  onStats?: (stats: ModelStats) => void
  animationId: string | null
  lipSyncController: LipSyncController | null
}) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void; addEventListener: (type: string, fn: () => void) => void; removeEventListener: (type: string, fn: () => void) => void } | null }
  const groupRef = useRef<THREE.Group>(null)
  const vrmRef = useRef<VRM | null>(null)
  const mixerRef = useRef<THREE.AnimationMixer | null>(null)
  const currentActionRef = useRef<THREE.AnimationAction | null>(null)
  const heightRef = useRef(1.6)

  // This preview's own copy of the body, never useLoader's shared cache (Merge Kid, 14 Dec): freed when the next body is
  // shown or the gallery closes, and a body still loading when the visitor moved on is freed as it arrives (ownLoad).
  const [gltf, setGltf] = useState<GLTF | null>(null)
  const [loadError, setLoadError] = useState<Error | null>(null)
  useEffect(() => {
    setGltf(null)
    setLoadError(null)
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser))
    const owned = ownLoad(
      () => loader.loadAsync(url),
      (loaded) => VRMUtils.deepDispose(loaded.scene),
      setGltf,
      (error) => setLoadError(error instanceof Error ? error : new Error(String(error))),
    )
    return () => owned.release()
  }, [url])
  // The error boundary around the preview shows the failure, as it did for useLoader's thrown errors.
  if (loadError) throw loadError

  const [vrm, setVrm] = useState<VRM | null>(null)

  // Ref-stable onStats — prevents effect re-fire on parent re-render
  const onStatsRef = useRef(onStats)
  onStatsRef.current = onStats

  // One-shot framing + mixer init (supports native VRMs and rigged conjured GLBs)
  useEffect(() => {
    if (!gltf) return
    const nativeVrm = gltf.userData.vrm as VRM | undefined
    const createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, url.split('/').pop())
    const activeVrm = nativeVrm ?? createdGlbVrm ?? null
    setVrm(activeVrm)
    if (!activeVrm) return

    VRMUtils.rotateVRM0(activeVrm)
    vrmRef.current = activeVrm
    mixerRef.current = new THREE.AnimationMixer(activeVrm.scene)

    // RAF so geometry is in the scene graph before Box3 reads
    const raf = requestAnimationFrame(() => {
      if (!groupRef.current) return
      groupRef.current.position.set(0, 0, 0)
      activeVrm.update(0)
      groupRef.current.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(activeVrm.scene, true)
      if (box.isEmpty()) return
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      // The body's middle at the origin, once: animations move bones, not the group, so the pivot stays put.
      groupRef.current.position.sub(center)
      heightRef.current = size.y
      // Arms out in the T-pose widen the box; idle they hang, so the height decides (a little width kept).
      const distance = fitDistance(camera, size.y, Math.min(size.x, size.y * 0.7))
      camera.position.copy(VIEW_DIRECTION).multiplyScalar(distance)
      camera.lookAt(0, 0, 0)
      camera.updateProjectionMatrix()
      if (controls) { controls.target.set(0, 0, 0); controls.update() }

      onStatsRef.current?.(extractModelStats(activeVrm.scene, gltf.animations || []))
    })

    return () => {
      cancelAnimationFrame(raf)
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      currentActionRef.current = null
      vrmRef.current = null
      setVrm(null)
      if (createdGlbVrm) disposeHumanoidVRM(createdGlbVrm)
    }
  }, [gltf, url, camera, controls])

  // A right drag moves the pivot up and down the body only: whatever the drag did sideways is given back.
  useEffect(() => {
    if (!controls) return
    const keepOnAxis = () => {
      const target = controls.target
      if (target.x === 0 && target.z === 0 && Math.abs(target.y) <= heightRef.current * 0.55) return
      const dx = target.x
      const dz = target.z
      const y = THREE.MathUtils.clamp(target.y, -heightRef.current * 0.55, heightRef.current * 0.55)
      const dy = target.y - y
      target.set(0, y, 0)
      camera.position.x -= dx
      camera.position.y -= dy
      camera.position.z -= dz
    }
    controls.addEventListener('change', keepOnAxis)
    return () => controls.removeEventListener('change', keepOnAxis)
  }, [controls, camera])

  // The clip picked, or the walk when none is.
  useEffect(() => {
    const v = vrmRef.current
    const mixer = mixerRef.current
    if (!v || !mixer) return
    let cancelled = false
    ;(async () => {
      try {
        // No clip picked: the player's walk (the owner, 15 Dec), the idle if that cannot be made for this body.
        const clip = animationId
          ? await clipForBody(animationId, v, url)
          : (await clipForBody(currentGaitClip('walk'), v, url).catch(() => null)) ?? await clipForBody('idle', v, url)
        if (!clip || cancelled || !vrmRef.current || !mixerRef.current) return
        const nextAction = mixerRef.current.clipAction(clip)
        nextAction.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.3).play()
        const prev = currentActionRef.current
        if (prev && prev !== nextAction) prev.crossFadeTo(nextAction, 0.3, false)
        currentActionRef.current = nextAction
      } catch (err) {
        console.warn('[AvatarGallery] animation load failed:', err)
      }
    })()

    return () => { cancelled = true }
  }, [animationId, url, vrm])

  useFrame((_, delta) => {
    mixerRef.current?.update(delta)

    const expr = vrmRef.current?.expressionManager
    if (expr) {
      const lipActive = Boolean(lipSyncController?.isActive)
      const lipState = lipActive && lipSyncController ? lipSyncController.update() : null
      const extraMouth = lipActive && lipSyncController ? (lipSyncController.getMouthWeights?.() ?? null) : null
      applyLivingFaceFrame(expr, {
        blink: 0,
        lipState,
        extraMouth,
      })
    }

    vrmRef.current?.update(delta)
  })

  return (
    <group ref={groupRef}>
      {vrm && <primitive object={vrm.scene} />}
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// THUMBNAIL GEN — studio grey bg, ONE renderer rig reused across all thumbs
// (Chrome caps live WebGL contexts at 16 — creating+disposing per-thumb thrashes)
// ═══════════════════════════════════════════════════════════════════════════════

interface ThumbRig {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  loader: GLTFLoader
  dispose: () => void
}

/** The tiles' background, and the thumbnails' (one colour for all, 25 Nov: "some have gray, some black"). */
const THUMB_BACKGROUND = AVATAR_THUMB_BACKGROUND
/** Bumped when the thumbnails' look changes: part of their address, so a browser does not show the old ones. */
const THUMB_STYLE = AVATAR_THUMB_STYLE

function createThumbRig(): ThumbRig {
  const size = AVATAR_THUMB_SIZE
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setSize(size, size)
  renderer.setPixelRatio(1)
  renderer.setClearColor(THUMB_BACKGROUND, 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(THUMB_BACKGROUND)
  const camera = new THREE.PerspectiveCamera(AVATAR_THUMB_FOV, 1, 0.05, 100)
  scene.add(new THREE.AmbientLight(0x9a96b0, 1.4))
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.0)
  keyLight.position.set(3, 5, 3)
  scene.add(keyLight)
  const fillLight = new THREE.DirectionalLight(0xaabbff, 0.8)
  fillLight.position.set(-3, 2, -1)
  scene.add(fillLight)

  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))

  return {
    renderer,
    scene,
    camera,
    loader,
    dispose: () => {
      renderer.dispose()
      scene.clear()
    },
  }
}

/**
 * A thumbnail: the avatar in its idle pose (not the T-pose), whole, from a little above and to the side, looking at
 * its middle (the owner, 25 Nov: the old ones looked at the chin and cut the legs off).
 */
async function renderVrmThumbnailWithRig(
  rig: ThumbRig,
  vrmUrl: string,
  isCancelled?: () => boolean,
): Promise<Blob | null> {
  const { renderer, scene, camera, loader } = rig

  const gltf = await loader.loadAsync(vrmUrl)
  if (isCancelled?.()) {
    const nativeOnCancel = gltf.userData.vrm as VRM | undefined
    VRMUtils.deepDispose(nativeOnCancel ? nativeOnCancel.scene : gltf.scene)
    return null
  }
  const nativeVrm = gltf.userData.vrm as VRM | undefined
  const createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, vrmUrl.split('/').pop())
  const vrm = nativeVrm ?? createdGlbVrm ?? null
  if (!vrm) {
    VRMUtils.deepDispose(gltf.scene)
    throw new Error('No VRM or humanoid skeleton data')
  }
  VRMUtils.rotateVRM0(vrm)

  const group = new THREE.Group()
  group.add(vrm.scene)
  scene.add(group)
  let mixer: THREE.AnimationMixer | null = null
  try {
    // The idle pose, a moment into the loop (fallback to ual-idle or relaxed arms so thumbnails never render in a T-pose).
    const idle =
      (await clipForBody('idle', vrm, `thumb::${vrmUrl}`).catch(() => null)) ??
      (await clipForBody('ual-idle', vrm, `thumb::${vrmUrl}`).catch(() => null))
    if (isCancelled?.()) return null
    if (idle) {
      mixer = new THREE.AnimationMixer(vrm.scene)
      mixer.clipAction(idle).play()
      mixer.setTime(0.8)
    } else {
      applyNaturalFallbackPose(vrm)
    }
    vrm.update(0)
    group.updateMatrixWorld(true)
    // Measure exact posed skinned bounds and frame all 8 corners from the canonical hero angle.
    const box = measurePosedAvatarBox(vrm.scene)
    const framed = frameAvatarBox(box, { fovDeg: camera.fov, aspect: 1 })
    camera.aspect = 1
    camera.near = framed.near
    camera.far = framed.far
    camera.updateProjectionMatrix()
    camera.position.copy(framed.position)
    camera.lookAt(framed.aim)

    if (isCancelled?.()) return null
    renderer.render(scene, camera)
    const canvas = renderer.domElement
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('toBlob failed')), 'image/jpeg', 0.86)
    })
  } finally {
    // Remove the VRM from the scene so the next thumb renders alone, and free it.
    mixer?.stopAllAction()
    scene.remove(group)
    if (createdGlbVrm) {
      disposeHumanoidVRM(createdGlbVrm)
      VRMUtils.deepDispose(gltf.scene)
    } else {
      VRMUtils.deepDispose(vrm.scene)
    }
  }
}

/** Render and save one thumbnail (the gallery's own route). */
async function saveThumbnail(rig: ThumbRig, avatar: { id: string; file: string; url?: string }): Promise<boolean> {
  const blob = await renderVrmThumbnailWithRig(rig, `${OASIS_BASE}${avatarUrlOf(avatar)}`)
  if (!blob) return false
  const form = new FormData()
  form.append('id', avatar.id)
  form.append('thumbnail', blob, `${avatar.id}.jpg`)
  const response = await fetch(`${OASIS_BASE}/api/avatar-thumbs`, { method: 'PUT', body: form })
  return response.ok
}

// Dev: window.__oasisRedoAvatarThumbs() renders every catalogue avatar's thumbnail again (after a change of look);
// `extra` adds avatars found only on disk ({ id, file }), or `only` limits it to those.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as Record<string, unknown>).__oasisRedoAvatarThumbs = async (extra: Array<{ id: string; file: string }> = [], only = false) => {
    const rig = createThumbRig()
    const done: string[] = []
    const failed: string[] = []
    try {
      for (const avatar of only ? extra : [...CATALOG_AVATARS, ...extra]) {
        try { if (await saveThumbnail(rig, avatar)) done.push(avatar.id); else failed.push(avatar.id) } catch { failed.push(avatar.id) }
      }
    } finally {
      rig.dispose()
    }
    return { done: done.length, failed }
  }
}

// YOUR WALK: compare the walks, runs and sprints on the avatar shown, and pick yours (25 Nov)
// ═══════════════════════════════════════════════════════════════════════════════

const GAIT_ROWS: Array<[GaitState, string]> = [['walk', 'Walk'], ['run', 'Run'], ['sprint', 'Sprint']]

/**
 * Whether the Mixamo clips (.fbx) are on this Oasis: never in the package or on a hosted one (the licence cut leaves
 * them out), and only where the files really are (one is asked for). False until known, so nothing that cannot play
 * is offered meanwhile.
 */
function useMixamoHere(): boolean {
  const [here, setHere] = useState(false)
  useEffect(() => {
    if (!mixamoGaitsAvailable()) return
    let live = true
    fetch(`${OASIS_BASE}/animations/${encodeURIComponent('Unarmed Walk Forward.fbx')}`, { method: 'HEAD' })
      .then(r => { if (live) setHere(r.ok) })
      .catch(() => { if (live) setHere(false) })
    return () => { live = false }
  }, [])
  return here
}

const SERIF_FACE = "var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif"

interface AvatarGalleryPalette {
  divider: string
  titleColor: string
  titleFont?: string
  titleSmallCaps?: boolean
  subColor: string
  text: string
  muted: string
  label: string
  stickyBg: string
  sectionBg: string
  sectionBorder: string
  cardBg: string
  cardBorder: string
  cardPreviewBg: string
  cardPreviewBorder: string
  cardPreviewText: string
  cardActiveBg: string
  cardActiveBorder: string
  noAvatarActiveBg: string
  noAvatarActiveBorder: string
  noAvatarActiveText: string
  chipBg: string
  chipBorder: string
  chipText: string
  chipActiveBg: string
  chipActiveBorder: string
  chipActiveText: string
  chipPlayingBg: string
  chipPlayingBorder: string
  cc0Color: string
  cc0Border: string
  mixamoColor: string
  mixamoBorder: string
  selectBg: string
  selectBorder: string
  selectShadow: string
  selectText: string
  selectedBg: string
  selectedBorder: string
  selectedText: string
  voiceBg: string
  voiceBorder: string
  voiceText: string
  stopBg: string
  stopBorder: string
  stopText: string
  vpBtnBg: string
  vpBtnBorder: string
  vpBtnText: string
  vpBtnActiveBg: string
  vpBtnActiveBorder: string
  vpBtnActiveText: string
  ratingBg: string
  ratingActiveBg: string
  ratingActiveBorder: string
  ratingStar: string
  ratingNo: string
}

const AVATAR_GALLERY_PALETTE: Record<MenuStyleId, AvatarGalleryPalette> = {
  glass: {
    divider: 'rgba(255,255,255,0.12)',
    titleColor: '#f4fbff',
    subColor: 'rgba(215,243,255,0.72)',
    text: '#f4fbff',
    muted: 'rgba(236,232,224,0.72)',
    label: 'rgba(215,243,255,0.78)',
    stickyBg: 'rgba(18,24,34,0.78)',
    sectionBg: 'rgba(255,255,255,0.05)',
    sectionBorder: 'rgba(255,255,255,0.14)',
    cardBg: 'rgba(255,255,255,0.05)',
    cardBorder: 'rgba(255,255,255,0.14)',
    cardPreviewBg: 'rgba(143,211,255,0.18)',
    cardPreviewBorder: 'rgba(143,211,255,0.7)',
    cardPreviewText: '#ffffff',
    cardActiveBg: 'rgba(34,197,94,0.15)',
    cardActiveBorder: 'rgba(52,211,153,0.48)',
    noAvatarActiveBg: 'rgba(239,68,68,0.18)',
    noAvatarActiveBorder: 'rgba(248,113,113,0.55)',
    noAvatarActiveText: '#fca5a5',
    chipBg: 'rgba(255,255,255,0.06)',
    chipBorder: 'rgba(255,255,255,0.16)',
    chipText: 'rgba(255,255,255,0.84)',
    chipActiveBg: 'rgba(143,211,255,0.22)',
    chipActiveBorder: 'rgba(143,211,255,0.72)',
    chipActiveText: '#ffffff',
    chipPlayingBg: 'rgba(143,211,255,0.16)',
    chipPlayingBorder: 'rgba(143,211,255,0.5)',
    cc0Color: '#6ee7b7',
    cc0Border: 'rgba(110,231,183,0.5)',
    mixamoColor: '#fcd34d',
    mixamoBorder: 'rgba(252,211,77,0.55)',
    selectBg: 'rgba(143,211,255,0.24)',
    selectBorder: 'rgba(143,211,255,0.75)',
    selectShadow: '0 0 22px rgba(143,211,255,0.28)',
    selectText: '#ffffff',
    selectedBg: 'rgba(34,197,94,0.16)',
    selectedBorder: 'rgba(52,211,153,0.5)',
    selectedText: '#6ee7b7',
    voiceBg: 'rgba(143,211,255,0.22)',
    voiceBorder: 'rgba(143,211,255,0.7)',
    voiceText: '#ffffff',
    stopBg: 'rgba(255,80,80,0.25)',
    stopBorder: 'rgba(255,110,110,0.8)',
    stopText: '#ffe4e6',
    vpBtnBg: 'rgba(18,24,34,0.8)',
    vpBtnBorder: 'rgba(255,255,255,0.22)',
    vpBtnText: 'rgba(255,255,255,0.82)',
    vpBtnActiveBg: 'rgba(143,211,255,0.22)',
    vpBtnActiveBorder: 'rgba(143,211,255,0.65)',
    vpBtnActiveText: '#ffffff',
    ratingBg: 'rgba(255,255,255,0.05)',
    ratingActiveBg: 'rgba(251,191,36,0.25)',
    ratingActiveBorder: 'rgba(251,191,36,0.65)',
    ratingStar: '#fbbf24',
    ratingNo: '#f87171',
  },
  forged: {
    divider: 'rgba(201,162,86,0.3)',
    titleColor: '#f1dca8',
    titleFont: SERIF_FACE,
    subColor: 'rgba(233,207,143,0.78)',
    text: '#efe6d2',
    muted: 'rgba(239,230,210,0.74)',
    label: '#e3c27a',
    stickyBg: 'rgba(14,15,20,0.94)',
    sectionBg: 'linear-gradient(180deg, rgba(52,43,29,0.62), rgba(22,18,13,0.7))',
    sectionBorder: 'rgba(201,162,86,0.45)',
    cardBg: 'rgba(22,18,13,0.72)',
    cardBorder: 'rgba(201,162,86,0.35)',
    cardPreviewBg: 'rgba(74,58,28,0.65)',
    cardPreviewBorder: '#f5c96a',
    cardPreviewText: '#fff3cf',
    cardActiveBg: 'rgba(20,56,38,0.52)',
    cardActiveBorder: 'rgba(110,231,183,0.55)',
    noAvatarActiveBg: 'rgba(92,26,20,0.55)',
    noAvatarActiveBorder: 'rgba(224,96,76,0.65)',
    noAvatarActiveText: '#ffd2c4',
    chipBg: 'linear-gradient(180deg, #2b2a2e 0%, #17161a 55%, #0e0d10 100%)',
    chipBorder: '#6b4a1e',
    chipText: '#e9cf8f',
    chipActiveBg: 'linear-gradient(180deg, #4a3a1c 0%, #2a1f0e 60%, #1a1309 100%)',
    chipActiveBorder: '#ecc978',
    chipActiveText: '#fff3cf',
    chipPlayingBg: 'rgba(201,162,86,0.2)',
    chipPlayingBorder: 'rgba(236,201,120,0.65)',
    cc0Color: '#86efac',
    cc0Border: 'rgba(110,231,183,0.5)',
    mixamoColor: '#fcd34d',
    mixamoBorder: 'rgba(252,211,77,0.55)',
    selectBg: 'linear-gradient(180deg, #5a431d 0%, #3a290f 65%, #241808 100%)',
    selectBorder: '#ecc978',
    selectShadow: '0 0 18px rgba(236,201,120,0.28)',
    selectText: '#fff3cf',
    selectedBg: 'rgba(20,56,38,0.58)',
    selectedBorder: 'rgba(110,231,183,0.55)',
    selectedText: '#86efac',
    voiceBg: 'linear-gradient(180deg, #4a3a1c 0%, #2a1f0e 100%)',
    voiceBorder: '#ecc978',
    voiceText: '#fff3cf',
    stopBg: 'linear-gradient(180deg, #4a1e18 0%, #2a0f0b 100%)',
    stopBorder: '#b8432f',
    stopText: '#ffd2c4',
    vpBtnBg: 'rgba(20,18,16,0.85)',
    vpBtnBorder: 'rgba(201,162,86,0.45)',
    vpBtnText: '#e9cf8f',
    vpBtnActiveBg: 'rgba(74,58,28,0.88)',
    vpBtnActiveBorder: '#ecc978',
    vpBtnActiveText: '#fff3cf',
    ratingBg: 'rgba(22,18,13,0.72)',
    ratingActiveBg: 'rgba(201,162,86,0.28)',
    ratingActiveBorder: '#ecc978',
    ratingStar: '#f5c96a',
    ratingNo: '#fca5a5',
  },
  parchment: {
    divider: 'rgba(107,74,30,0.42)',
    titleColor: '#34230f',
    titleFont: SERIF_FACE,
    subColor: '#34230f',
    text: '#241608',
    muted: '#34230f',
    label: '#34230f',
    stickyBg: 'rgba(241,226,192,0.92)',
    sectionBg: 'rgba(255,248,226,0.48)',
    sectionBorder: 'rgba(107,74,30,0.55)',
    cardBg: 'rgba(255,248,226,0.52)',
    cardBorder: 'rgba(107,74,30,0.5)',
    cardPreviewBg: 'rgba(155,42,28,0.12)',
    cardPreviewBorder: '#9b2a1c',
    cardPreviewText: '#7b1d14',
    cardActiveBg: 'rgba(22,101,52,0.14)',
    cardActiveBorder: '#166534',
    noAvatarActiveBg: 'rgba(155,42,28,0.14)',
    noAvatarActiveBorder: '#9b2a1c',
    noAvatarActiveText: '#7b1d14',
    chipBg: 'linear-gradient(180deg, #e8d3a4 0%, #d6bb82 100%)',
    chipBorder: '#6e4a22',
    chipText: '#3f270c',
    chipActiveBg: 'linear-gradient(180deg, #6e4418 0%, #52310f 100%)',
    chipActiveBorder: '#3d2309',
    chipActiveText: '#fbecc8',
    chipPlayingBg: 'rgba(155,42,28,0.14)',
    chipPlayingBorder: '#9b2a1c',
    cc0Color: '#14532d',
    cc0Border: 'rgba(22,101,52,0.55)',
    mixamoColor: '#9a3a0a',
    mixamoBorder: 'rgba(154,58,10,0.55)',
    selectBg: 'linear-gradient(180deg, #6e4418 0%, #4e2f0e 100%)',
    selectBorder: '#3d2309',
    selectShadow: '0 4px 12px rgba(60,35,10,0.28)',
    selectText: '#fbecc8',
    selectedBg: 'rgba(22,101,52,0.15)',
    selectedBorder: '#166534',
    selectedText: '#14532d',
    voiceBg: 'linear-gradient(180deg, #6e4418 0%, #4e2f0e 100%)',
    voiceBorder: '#3d2309',
    voiceText: '#fbecc8',
    stopBg: 'rgba(155,42,28,0.16)',
    stopBorder: '#9b2a1c',
    stopText: '#7b1d14',
    vpBtnBg: 'rgba(243,228,194,0.9)',
    vpBtnBorder: '#6e4a22',
    vpBtnText: '#3f270c',
    vpBtnActiveBg: '#5c3812',
    vpBtnActiveBorder: '#3d2309',
    vpBtnActiveText: '#fbecc8',
    ratingBg: 'rgba(255,248,226,0.6)',
    ratingActiveBg: 'rgba(154,58,10,0.2)',
    ratingActiveBorder: '#9a3a0a',
    ratingStar: '#9a3a0a',
    ratingNo: '#7b1d14',
  },
  terminal: {
    divider: 'rgba(34,197,94,0.38)',
    titleColor: '#4ade80',
    titleFont: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace",
    titleSmallCaps: false,
    subColor: '#fbbf24',
    text: '#b8f8c8',
    muted: '#86efac',
    label: '#fbbf24',
    stickyBg: '#050b07',
    sectionBg: '#07120a',
    sectionBorder: 'rgba(34,197,94,0.5)',
    cardBg: '#07120a',
    cardBorder: 'rgba(34,197,94,0.42)',
    cardPreviewBg: '#0d2616',
    cardPreviewBorder: '#86efac',
    cardPreviewText: '#dcfce7',
    cardActiveBg: 'rgba(20,56,38,0.65)',
    cardActiveBorder: '#4ade80',
    noAvatarActiveBg: 'rgba(120,24,24,0.55)',
    noAvatarActiveBorder: '#f87171',
    noAvatarActiveText: '#fecaca',
    chipBg: '#07140c',
    chipBorder: '#22c55e',
    chipText: '#9bf6b8',
    chipActiveBg: '#22c55e',
    chipActiveBorder: '#86efac',
    chipActiveText: '#041108',
    chipPlayingBg: '#10321d',
    chipPlayingBorder: '#fbbf24',
    cc0Color: '#4ade80',
    cc0Border: 'rgba(74,222,128,0.55)',
    mixamoColor: '#fbbf24',
    mixamoBorder: 'rgba(251,191,36,0.55)',
    selectBg: '#22c55e',
    selectBorder: '#86efac',
    selectShadow: '0 0 14px rgba(34,197,94,0.3)',
    selectText: '#041108',
    selectedBg: 'rgba(20,56,38,0.65)',
    selectedBorder: '#4ade80',
    selectedText: '#86efac',
    voiceBg: '#07140c',
    voiceBorder: '#22c55e',
    voiceText: '#b8f8c8',
    stopBg: '#240a0a',
    stopBorder: '#f87171',
    stopText: '#fecaca',
    vpBtnBg: '#07140c',
    vpBtnBorder: '#22c55e',
    vpBtnText: '#9bf6b8',
    vpBtnActiveBg: '#22c55e',
    vpBtnActiveBorder: '#86efac',
    vpBtnActiveText: '#041108',
    ratingBg: '#040a06',
    ratingActiveBg: '#143822',
    ratingActiveBorder: '#fbbf24',
    ratingStar: '#fbbf24',
    ratingNo: '#fecaca',
  },
}

const AVATAR_GALLERY_CSS = `
[data-avatar-gallery][data-mobile="1"][data-kit-style="forged"] { border-width: 14px 10px 10px 10px; border-image-width: 14px 10px 10px 10px; background-position: 2px 5px; background-size: calc(100% - 4px) calc(100% - 7px); }
[data-avatar-gallery][data-mobile="1"][data-kit-style="parchment"] { border-top-width: 3px; border-bottom-width: 3px; }
[data-avatar-gallery][data-kit-style="parchment"] { text-shadow: none; font-family: var(--font-space-grotesk), 'Space Grotesk', 'Segoe UI', system-ui, sans-serif; }
`

function GaitPicker({ previewing, onPreview, palette }: { previewing: string | null; onPreview: (id: string) => void; palette: AvatarGalleryPalette }) {
  const [, setVersion] = useState(0)
  // Mixamo's files stay on this PC (not in the package): offered only where they are.
  const mixamoHere = useMixamoHere()
  return (
    <div data-gait-picker style={{ marginTop: 18, padding: 12, borderRadius: 12, background: palette.sectionBg, border: `1px solid ${palette.sectionBorder}` }}>
      <div style={{ fontSize: 10, color: palette.label, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, marginBottom: 4 }}>
        Your walk, run and sprint
      </div>
      <div style={{ fontSize: 10, color: palette.muted, marginBottom: 10, lineHeight: 1.4 }}>
        Click one: it plays here, and your own avatar walks that way from now on. Steps and footstep sounds follow your speed with any of them.
      </div>
      {GAIT_ROWS.map(([state, label]) => {
        const inUse = currentGaitClip(state)
        return (
          <div key={state} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            <span style={{ width: 52, fontSize: 10, color: palette.text, fontWeight: 700 }}>{label}</span>
            {GAIT_CHOICES[state].filter(choice => !choice.mixamo || mixamoHere).map(choice => {
              const active = inUse === choice.id
              const playing = previewing === choice.id
              return (
                <button
                  key={choice.id}
                  type="button"
                  data-gait-choice={choice.id}
                  onClick={() => { setGaitPick(state, choice.id); setVersion(v => v + 1); onPreview(choice.id) }}
                  title={choice.mixamo ? 'Mixamo: fine on your PC, not in the package' : 'Quaternius, CC0: ships with the Oasis'}
                  style={{
                    fontSize: 10, padding: '4px 8px', borderRadius: 6, fontFamily: 'monospace', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 5,
                    background: active ? palette.selectedBg : playing ? palette.chipPlayingBg : palette.chipBg,
                    color: active ? palette.selectedText : palette.chipText,
                    border: `1px solid ${active ? palette.selectedBorder : playing ? palette.chipPlayingBorder : palette.chipBorder}`,
                  }}
                >
                  {active ? '✓ ' : ''}{choice.label}
                  <span style={{ fontSize: 8, fontWeight: 700, padding: '0 3px', borderRadius: 3, border: `1px solid ${choice.mixamo ? palette.mixamoBorder : palette.cc0Border}`, color: choice.mixamo ? palette.mixamoColor : palette.cc0Color }}>
                    {choice.mixamo ? 'Mixamo' : 'CC0'}
                  </span>
                </button>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AVATAR GALLERY — shared selector for user + all agents
// ═══════════════════════════════════════════════════════════════════════════════

interface AvatarGalleryProps {
  currentAvatarUrl: string | null
  onSelect: (avatarUrl: string | null) => void
  onClose: () => void
}

function useAvatarGalleryMobileLayout(): boolean {
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const query = window.matchMedia('(max-width: 700px)')
    const update = () => setIsMobile(query.matches || isProbablyMobileDevice())
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)

    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update)
      return () => {
        query.removeEventListener('change', update)
        window.removeEventListener('resize', update)
        window.removeEventListener('orientationchange', update)
      }
    }

    query.addListener(update)
    return () => {
      query.removeListener(update)
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  return isMobile
}

export function AvatarGallery({ currentAvatarUrl, onSelect, onClose }: AvatarGalleryProps) {
  const kit = useKitStyle()
  const palette = AVATAR_GALLERY_PALETTE[kit]
  // A phone (touch device) gets the live body too, at a lighter pixel ratio, its picture shown until the body is in.
  const [phonePreview] = useState(() => typeof window !== 'undefined' && isProbablyMobileDevice())
  // The deployed Oasis refuses thumbnail writes: no phone renders bodies in the background for nothing.
  const hosted = useIsHostedOasis()
  // Which showing of a body has drawn (previewRequestFor): readiness belongs to one mounted request, never to an id.
  const [loadedPreviewRequest, setLoadedPreviewRequest] = useState<PreviewRequest | null>(null)
  useUILayer('avatar-gallery', true)
  // Only clips that can play here are listed (offeredClips): no Mixamo .fbx where those files are not.
  const mixamoHere = useMixamoHere()
  const mobileLayout = useAvatarGalleryMobileLayout()
  const [diskAvatars, setDiskAvatars] = useState<AvatarEntry[]>([])
  const [diskScanCompleted, setDiskScanCompleted] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'gallery' | 'conjured'>('all')
  const userPickedPreviewRef = useRef(false)
  const allAvatars = useMemo<AvatarEntry[]>(() => mergeAvatarList(diskAvatars, diskScanCompleted), [diskAvatars, diskScanCompleted])
  const conjuredCount = useMemo(() => allAvatars.filter(a => a.source === 'conjured').length, [allAvatars])
  const galleryCount = allAvatars.length - conjuredCount
  const visibleAvatars = useMemo(() => {
    if (sourceFilter === 'conjured') return allAvatars.filter(a => a.source === 'conjured')
    if (sourceFilter === 'gallery') return allAvatars.filter(a => a.source !== 'conjured')
    return allAvatars
  }, [allAvatars, sourceFilter])

  const [previewAvatar, setPreviewAvatar] = useState<AvatarEntry | null>(null)
  const previewRequest = useMemo(() => previewRequestFor(previewAvatar?.id), [previewAvatar?.id])
  const [previewStats, setPreviewStats] = useState<ModelStats | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [autoRotate, setAutoRotate] = useState(true)
  const [backdropImage, setBackdropImage] = useSharedBackdrop()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [thumbIds, setThumbIds] = useState<Set<string>>(new Set())
  const [thumbsLoaded, setThumbsLoaded] = useState(false)
  const [autoGen, setAutoGen] = useState<{ done: number; total: number; active: boolean }>({ done: 0, total: 0, active: false })

  const [animationId, setAnimationId] = useState<string | null>(null)
  const [animCategory, setAnimCategory] = useState<AnimCategory>('dance')
  // Dances waiting for the owner's verdict (/api/dance-review): a Review tab, a rating for each.
  const [reviewClips, setReviewClips] = useState<ReviewClip[]>([])
  useEffect(() => {
    let live = true
    fetch('/api/dance-review').then(r => (r.ok ? r.json() : { clips: [] })).then((data: { clips?: ReviewClip[] }) => {
      if (!live || !Array.isArray(data.clips)) return
      for (const clip of data.clips) {
        if (!ANIMATION_LIBRARY.some(a => a.id === clip.id)) ANIMATION_LIBRARY.push({ id: clip.id, filename: clip.filename, label: clip.label, category: 'review' })
      }
      setReviewClips(data.clips)
    }).catch(() => {})
    return () => { live = false }
  }, [])
  const rateClip = useCallback((id: string, rating: number) => {
    setReviewClips(clips => {
      const next = clips.map(clip => (clip.id === id ? { ...clip, rating } : clip))
      // On to the next one not rated yet (after this one, then from the top).
      const at = next.findIndex(clip => clip.id === id)
      const following = [...next.slice(at + 1), ...next.slice(0, at)].find(clip => clip.rating === null)
      if (following) setAnimationId(following.id)
      return next
    })
    void fetch('/api/dance-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, rating }) }).catch(() => {})
  }, [])

  const [voicePlaying, setVoicePlaying] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  // Track the last-played track index so we never play the same voice twice in a row.
  // Without this, HTMLAudio + random picker means ~33% of presses hit the same voice,
  // which LOOKS like a "voice missing" bug even when all 3 MP3s are distinct on disk.
  const lastTrackIndexRef = useRef<number>(-1)
  // ░▒▓ One lipsync controller for the gallery's lifetime. Hoisted so         ▓▒░
  // ░▒▓ switching avatars (preview re-mount) doesn't force re-attach on       ▓▒░
  // ░▒▓ the same audio element — lip-sync.ts's WeakSet guard bails out        ▓▒░
  // ░▒▓ when a FRESH controller tries to re-attach an already-connected el.   ▓▒░
  const [lipSyncController, setLipSyncController] = useState<LipSyncController | null>(null)

  const selectedAvatar = allAvatars.find(avatar => isSameAvatarUrl(currentAvatarUrl, avatar)) || null

  // ░▒▓ Lipsync controller — create once, detach on unmount ▓▒░
  useEffect(() => {
    const ctrl = createLipSyncController()
    setLipSyncController(ctrl)
    return () => ctrl.detach()
  }, [])

  // ░▒▓ Initial thumb list + runtime disk scan ▓▒░
  useEffect(() => {
    fetch(`${OASIS_BASE}/api/avatar-thumbs`)
      .then(r => r.json())
      .then((ids: string[]) => setThumbIds(new Set(ids)))
      .catch(() => {})
      .finally(() => setThumbsLoaded(true))

    fetch(`${OASIS_BASE}/api/avatars/list`)
      .then(r => r.json())
      .then((entries: AvatarEntry[]) => {
        if (Array.isArray(entries)) setDiskAvatars(entries)
      })
      .catch(() => {})
      .finally(() => setDiskScanCompleted(true))
  }, [])

  // ░▒▓ Auto-generate missing thumbs once BOTH /api/avatar-thumbs and /api/avatars/list resolve ▓▒░
  // Uses ONE shared renderer rig per batch (creating a WebGLRenderer per-thumb churns the GPU
  // and can exceed Chrome's 16-live-context cap) and reschedules if new avatars arrive mid-batch.
  const thumbRunnerRef = useRef<ReturnType<typeof createThumbBatchRunner<AvatarEntry>> | null>(null)
  useEffect(() => {
    let rig: ThumbRig | null = null
    const disposeRig = () => {
      if (rig) {
        rig.dispose()
        rig = null
      }
    }
    const runner = createThumbBatchRunner<AvatarEntry>({
      generateOne: async (avatar, isDisposed) => {
        if (isDisposed()) return false
        if (!rig) rig = createThumbRig()
        try {
          const blob = await renderVrmThumbnailWithRig(rig, `${OASIS_BASE}${avatarUrlOf(avatar)}`, isDisposed)
          if (!blob || isDisposed()) return false
          const form = new FormData()
          form.append('id', avatar.id)
          form.append('thumbnail', blob, `${avatar.id}.jpg`)
          const response = await fetch(`${OASIS_BASE}/api/avatar-thumbs`, { method: 'PUT', body: form })
          return !isDisposed() && response.ok
        } catch (err) {
          if (!isDisposed()) console.warn(`[AvatarGallery] Thumb gen failed for ${avatar.name}:`, err)
          return false
        }
      },
      onThumbSaved: (id) => {
        setThumbIds(prev => {
          if (prev.has(id)) return prev
          const next = new Set(prev)
          next.add(id)
          return next
        })
      },
      onProgress: (progress) => setAutoGen(progress),
      onBatchEnd: disposeRig,
    })
    thumbRunnerRef.current = runner
    return () => {
      // runner.dispose() frees the rig immediately when idle, or defers onBatchEnd until the
      // active item's await settles so renderVrmThumbnailWithRig never touches a disposed rig.
      runner.dispose()
      thumbRunnerRef.current = null
    }
  }, [])

  // Each body's picture: its own id, else a picture named like its file (Gary Grifter's is gary.jpg).
  const thumbOf = useMemo(() => thumbIdsByAvatar(allAvatars, thumbIds), [allAvatars, thumbIds])

  useEffect(() => {
    if (hosted) return
    thumbRunnerRef.current?.sync({
      avatars: allAvatars,
      existingThumbIds: new Set(thumbOf.keys()),
      thumbsLoaded,
      diskScanCompleted,
    })
  }, [allAvatars, thumbOf, thumbsLoaded, diskScanCompleted, hosted])

  useEffect(() => {
    if (!previewAvatar) {
      setPreviewAvatar(selectedAvatar || allAvatars[0] || null)
    } else if (selectedAvatar && !userPickedPreviewRef.current && previewAvatar.id !== selectedAvatar.id) {
      setPreviewAvatar(selectedAvatar)
    }
  }, [previewAvatar, selectedAvatar, allAvatars])

  useEffect(() => {
    setPreviewStats(null)
    setPreviewError(null)
    // Stop voice when switching avatars — audio element + controller persist
    audioElRef.current?.pause()
    setVoicePlaying(false)
  }, [previewAvatar?.id])

  // Audio lifecycle cleanup
  useEffect(() => {
    return () => {
      audioElRef.current?.pause()
      audioElRef.current = null
    }
  }, [])

  const handleSelect = useCallback(async (avatar: AvatarEntry | null) => {
    setSaving(true)
    onSelect(avatar ? avatarUrlOf(avatar) : null)
    setSaving(false)
  }, [onSelect])

  const handlePlayVoice = useCallback(async () => {
    if (voicePlaying) {
      audioElRef.current?.pause()
      setVoicePlaying(false)
      return
    }

    setVoiceError(null)
    try {
      // No-repeat random: pick any index except the last played one (with several tracks).
      const others = VOICE_TRACKS
        .map((_, i) => i)
        .filter(i => i !== lastTrackIndexRef.current)
      // one track: it plays every time
      const candidates = others.length ? others : VOICE_TRACKS.map((_, i) => i)
      const pickedIndex = candidates[Math.floor(Math.random() * candidates.length)]
      lastTrackIndexRef.current = pickedIndex
      const track = VOICE_TRACKS[pickedIndex]

      await resumeLipSyncContext()

      if (!audioElRef.current) {
        audioElRef.current = new Audio()
        audioElRef.current.crossOrigin = 'anonymous'
      }
      audioElRef.current.src = `${OASIS_BASE}${track}`
      // .load() forces the audio element to actually fetch the new src.
      // Without this, setting .src alone doesn't guarantee a reload and the
      // element may keep playing the previously-loaded clip.
      audioElRef.current.load()
      audioElRef.current.onended = () => {
        setVoicePlaying(false)
      }
      audioElRef.current.onerror = () => {
        setVoiceError('audio playback failed')
        setVoicePlaying(false)
      }
      // Attach ONCE per controller lifetime. Re-attaching stacks analyser→
      // destination paths, amplifying audio Nx. The source+analyser keep
      // working across audio element src changes.
      if (lipSyncController && !lipSyncController.isActive) {
        lipSyncController.attachAudio(audioElRef.current)
      }
      setVoicePlaying(true)
      await audioElRef.current.play()
    } catch (err) {
      console.warn('[AvatarGallery] voice play failed:', err)
      setVoiceError(err instanceof Error ? err.message : 'voice play failed')
      setVoicePlaying(false)
    }
  }, [voicePlaying, lipSyncController])

  if (typeof document === 'undefined') return null

  const filteredAnims = offeredClips(ANIMATION_LIBRARY, animCategory, mixamoHere)
  const reviewing = reviewClips.find(clip => clip.id === animationId) ?? null
  const ratedCount = reviewClips.filter(clip => clip.rating !== null).length
  const previewSizeBytes = allAvatars.find(avatar => avatar.file === previewAvatar?.file)?.sizeBytes ?? previewAvatar?.sizeBytes

  return createPortal(
    <div
      data-ui-panel
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'calc(var(--z-place) + 20)',
        display: 'flex',
        alignItems: mobileLayout ? 'stretch' : 'center',
        justifyContent: mobileLayout ? 'stretch' : 'center',
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(10px)',
        padding: mobileLayout ? 6 : 0,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <style>{AVATAR_GALLERY_CSS}</style>
      <div
        data-ui-panel
        data-avatar-gallery=""
        data-kit-style={kit}
        data-mobile={mobileLayout ? '1' : undefined}
        className="kit-panel"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        style={{
          width: mobileLayout ? 'calc(100vw - 12px)' : 1320,
          maxWidth: mobileLayout ? 'calc(100vw - 12px)' : '95vw',
          // dvh: a phone's browser bars take part of 100vh, which pushed the bottom of the list off the screen.
          height: mobileLayout ? 'calc(100dvh - 12px)' : undefined,
          maxHeight: mobileLayout ? 'calc(100dvh - 12px)' : '92vh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: mobileLayout ? '8px 10px' : '16px 20px',
            borderBottom: `1px solid ${palette.divider}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flexWrap: 'wrap' }}>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: mobileLayout ? 11 : 16,
                  color: palette.titleColor,
                  fontFamily: palette.titleFont,
                  fontVariant: palette.titleSmallCaps ? 'small-caps' : undefined,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                }}
              >
                OASIS AVATAR SELECTOR
              </h2>
              <p style={{ display: mobileLayout ? 'none' : undefined, margin: '4px 0 0', fontSize: 11, color: palette.subColor, fontFamily: 'monospace' }}>
                Shared selector for user + all agent bodies · {allAvatars.length} avatars
                {autoGen.active && (
                  <span style={{ marginLeft: 10, color: palette.label }}>
                    {'\u{1F4F7}'} rendering {autoGen.done}/{autoGen.total}
                  </span>
                )}
              </p>
            </div>
            {conjuredCount > 0 && (
              <div data-avatar-source-tabs style={{ display: 'flex', gap: 6 }}>
                {([
                  ['all', `All (${allAvatars.length})`],
                  ['gallery', `Gallery (${galleryCount})`],
                  ['conjured', `Conjured (${conjuredCount})`],
                ] as const).map(([key, label]) => {
                  const active = sourceFilter === key
                  return (
                    <button
                      key={key}
                      type="button"
                      data-avatar-source-tab={key}
                      aria-pressed={active}
                      onClick={() => setSourceFilter(key)}
                      style={{
                        padding: mobileLayout ? '3px 7px' : '5px 10px',
                        borderRadius: 999,
                        border: `1px solid ${active ? palette.chipActiveBorder : palette.chipBorder}`,
                        background: active ? palette.chipActiveBg : palette.chipBg,
                        color: active ? palette.chipActiveText : palette.chipText,
                        fontSize: mobileLayout ? 9 : 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <KitCloseButton onClick={onClose} title="Close Avatar Selector" />
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <div
            style={{
              width: mobileLayout ? 96 : 360,
              padding: mobileLayout ? 6 : 16,
              overflowY: 'auto',
              // The list scrolls under a finger without dragging the page behind it.
              overscrollBehavior: 'contain',
              touchAction: 'pan-y',
              display: 'grid',
              gridTemplateColumns: mobileLayout ? 'minmax(0, 1fr)' : 'repeat(3, minmax(0, 1fr))',
              gap: mobileLayout ? 6 : 10,
              alignContent: 'start',
              borderRight: `1px solid ${palette.divider}`,
            }}
          >
            <button
              onClick={() => { void handleSelect(null) }}
              style={{
                background: !currentAvatarUrl ? palette.noAvatarActiveBg : palette.cardBg,
                border: `1px solid ${!currentAvatarUrl ? palette.noAvatarActiveBorder : palette.cardBorder}`,
                borderRadius: mobileLayout ? 8 : 12,
                padding: mobileLayout ? 4 : 10,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: mobileLayout ? 4 : 10,
                transition: 'all 0.15s',
                minHeight: mobileLayout ? 88 : 142,
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: mobileLayout ? 62 : undefined,
                  aspectRatio: mobileLayout ? undefined : '1 / 1',
                  minHeight: 0,
                  overflow: 'hidden',
                  borderRadius: mobileLayout ? 7 : 10,
                  background: palette.noAvatarActiveBg,
                  border: `1px solid ${palette.noAvatarActiveBorder}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: mobileLayout ? 18 : 28,
                }}
              >
                🚫
              </div>
              <div style={{ display: 'grid', gap: 2, textAlign: 'left', flexShrink: 0 }}>
                <span style={{ fontSize: mobileLayout ? 8 : 10, color: !currentAvatarUrl ? palette.noAvatarActiveText : palette.text, lineHeight: 1.2, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  No Avatar
                </span>
                <span style={{ display: mobileLayout ? 'none' : undefined, fontSize: 9, color: palette.muted, fontFamily: 'monospace' }}>
                  remove shared body
                </span>
              </div>
            </button>

            {visibleAvatars.map(avatar => {
              const isSelected = isSameAvatarUrl(currentAvatarUrl, avatar)
              const isPreviewing = previewAvatar?.id === avatar.id
              const thumbId = thumbOf.get(avatar.id)
              const hasThumb = Boolean(thumbId)
              return (
                <button
                  key={avatar.id}
                  data-avatar-card={avatar.id}
                  data-avatar-source={avatar.source || 'gallery'}
                  onClick={() => {
                    userPickedPreviewRef.current = true
                    setPreviewAvatar(avatar)
                  }}
                  onDoubleClick={() => { void handleSelect(avatar) }}
                  onPointerEnter={event => { if (event.pointerType === 'mouse') warmBody(`${OASIS_BASE}${avatarUrlOf(avatar)}`) }}
                  style={{
                    background: isPreviewing
                      ? palette.cardPreviewBg
                      : isSelected
                        ? palette.cardActiveBg
                        : palette.cardBg,
                    border: `1px solid ${isPreviewing ? palette.cardPreviewBorder : isSelected ? palette.cardActiveBorder : palette.cardBorder}`,
                    borderRadius: mobileLayout ? 8 : 12,
                    padding: mobileLayout ? 4 : 10,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: mobileLayout ? 4 : 10,
                    transition: 'all 0.15s',
                    minHeight: mobileLayout ? 88 : 142,
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: mobileLayout ? 7 : 10,
                      background: THUMB_BACKGROUND,
                      border: `1px solid ${palette.divider}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      position: 'relative',
                    }}
                  >
                    {hasThumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`${OASIS_BASE}/avatars/gallery/thumbs/${thumbId}.jpg?v=${THUMB_STYLE}`}
                        alt={avatar.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <span style={{ fontSize: mobileLayout ? 18 : 24, opacity: 0.5 }}>{'\u{1F9D1}'}</span>
                    )}
                    {avatar.source === 'conjured' && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: mobileLayout ? 3 : 5,
                          right: mobileLayout ? 3 : 5,
                          padding: mobileLayout ? '1px 4px' : '2px 5px',
                          borderRadius: 999,
                          background: 'rgba(15,23,42,0.84)',
                          border: '1px solid rgba(56,189,248,0.45)',
                          color: '#38bdf8',
                          fontSize: mobileLayout ? 6 : 7,
                          fontWeight: 700,
                          letterSpacing: '0.06em',
                        }}
                      >
                        {mobileLayout ? 'GLB' : 'CONJURED'}
                      </div>
                    )}
                    {isSelected && (
                      <div
                        style={{
                          position: 'absolute',
                          top: mobileLayout ? 4 : 6,
                          left: mobileLayout ? 4 : 6,
                          padding: mobileLayout ? '1px 4px' : '2px 5px',
                          borderRadius: 999,
                          background: 'rgba(15,23,42,0.82)',
                          border: '1px solid rgba(34,197,94,0.32)',
                          color: '#22C55E',
                          fontSize: mobileLayout ? 6 : 8,
                          fontWeight: 700,
                          letterSpacing: '0.08em',
                        }}
                      >
                        {mobileLayout ? 'ON' : 'ACTIVE'}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'grid', gap: 2, textAlign: 'left' }}>
                    {/* The whole name, on two lines when it needs them (25 Nov: long names did not fit). */}
                    <span title={avatar.name} style={{ fontSize: mobileLayout ? 8 : 10, color: isPreviewing ? palette.cardPreviewText : palette.text, lineHeight: 1.2, fontWeight: isPreviewing ? 700 : 600, overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {avatar.name}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
            {previewAvatar ? (
              // Three columns on a desktop (the owner's install film, 4 Dec 13:19: thumbnails / the avatar / the details):
              // the avatar fills the middle, the details stand on the right with Select at their top, never scrolled away.
              <div style={{ display: 'flex', flexDirection: mobileLayout ? 'column' : 'row', flex: 1, minHeight: 0, overflow: 'hidden' }}>
                <div style={{ flex: mobileLayout ? '0 0 38vh' : '1 1 auto', minWidth: 0, position: 'relative', background: '#24262b' }}>
                  {/* Every device shows the live body (the owner's phone playtest, 14 Dec). Perf's 28 Nov lag on phones is
                      kept down: one body at a time (the last one freed on each switch), a lighter pixel ratio on a phone,
                      and the body's picture standing in until it is loaded. */}
                  {!previewReady(loadedPreviewRequest, previewRequest) && thumbOf.has(previewAvatar.id) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={previewAvatar.id}
                      data-avatar-preview-picture
                      src={`${OASIS_BASE}/avatars/gallery/thumbs/${thumbOf.get(previewAvatar.id)}.jpg?v=${THUMB_STYLE}`}
                      alt={previewAvatar.name}
                      draggable={false}
                      style={{ position: 'absolute', inset: 0, zIndex: 1, width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#1d1b27', pointerEvents: 'none' }}
                      onError={event => { event.currentTarget.style.visibility = 'hidden' }}
                    />
                  )}
                  <Canvas
                    camera={{ fov: 45, near: 0.01, far: 1000 }}
                    dpr={phonePreview ? [1, 1.5] : undefined}
                    style={{ width: '100%', height: '100%' }}
                    onCreated={({ gl }) => {
                      gl.domElement.style.touchAction = 'none'
                    }}
                  >
                    <StudioBackdrop imageUrl={backdropImage} />
                    <ambientLight intensity={0.7} />
                    <directionalLight position={[3, 5, 2]} intensity={1.0} />
                    <directionalLight position={[-3, 2, -1]} intensity={0.3} color="#b4c6e0" />
                    <OrbitControls
                      makeDefault
                      enableRotate
                      enablePan
                      screenSpacePanning
                      autoRotate={autoRotate}
                      autoRotateSpeed={1.5}
                      rotateSpeed={0.85}
                      minDistance={0.1}
                      maxDistance={100}
                      mouseButtons={{
                        LEFT: THREE.MOUSE.ROTATE,
                        MIDDLE: THREE.MOUSE.DOLLY,
                        // Right drag: the pivot up and down the body (VRMPreview keeps it on the body's axis).
                        RIGHT: THREE.MOUSE.PAN,
                      }}
                      touches={{
                        ONE: THREE.TOUCH.ROTATE,
                        TWO: THREE.TOUCH.DOLLY_PAN,
                      }}
                      onStart={() => setAutoRotate(false)}
                    />
                    <PreviewErrorBoundary
                      key={previewAvatar.id}
                      resetKey={previewAvatar.id}
                      onError={(err) => {
                        console.warn(`[AvatarGallery] Preview failed for ${previewAvatar.name}:`, err)
                        setPreviewError(err?.message || 'Could not load 3D preview')
                      }}
                    >
                      <Suspense fallback={null}>
                        <VRMPreview
                          key={previewAvatar.id}
                          url={`${OASIS_BASE}${avatarUrlOf(previewAvatar)}`}
                          onStats={(stats) => { setPreviewStats(stats); setLoadedPreviewRequest(previewRequest) }}
                          animationId={animationId}
                          lipSyncController={lipSyncController}
                        />
                      </Suspense>
                    </PreviewErrorBoundary>
                  </Canvas>
                  {previewError && (
                    <div
                      data-avatar-preview-error
                      style={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: 15,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        padding: 24,
                        textAlign: 'center',
                        background: 'rgba(15, 23, 42, 0.78)',
                        color: '#e2e8f0',
                        pointerEvents: 'none',
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 700, color: '#fca5a5' }}>
                        Could not load preview for {previewAvatar.name}
                      </span>
                      <span style={{ fontSize: 11, color: '#94a3b8', maxWidth: 360 }}>
                        Pick another body from the list on the left — the gallery is still active.
                      </span>
                    </div>
                  )}
                  {/* ░▒▓ Viewport controls — 1:1 with ModelPreviewPanel ▓▒░ */}
                  <div style={{ position: 'absolute', bottom: mobileLayout ? 6 : 8, right: mobileLayout ? 6 : 8, zIndex: 20, display: 'flex', gap: 4 }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) setBackdropImage(URL.createObjectURL(file))
                        e.target.value = ''
                      }}
                    />
                    {backdropImage && backdropImage !== DEFAULT_BACKDROP && (
                      <button
                        onClick={() => setBackdropImage(DEFAULT_BACKDROP)}
                        style={{
                          width: 28, height: 28, borderRadius: 6,
                          background: palette.vpBtnActiveBg,
                          border: `1px solid ${palette.vpBtnActiveBorder}`,
                          color: palette.vpBtnActiveText, fontSize: 12, cursor: 'pointer',
                        }}
                        title="Reset backdrop"
                      >✕</button>
                    )}
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      style={{
                        width: 28, height: 28, borderRadius: 6,
                        background: palette.vpBtnBg,
                        border: `1px solid ${palette.vpBtnBorder}`,
                        color: palette.vpBtnText, fontSize: 12, cursor: 'pointer',
                      }}
                      title="Upload custom backdrop"
                    >{'\u{1F5BC}'}</button>
                    <button
                      onClick={() => setAutoRotate(prev => !prev)}
                      style={{
                        width: 28, height: 28, borderRadius: 6,
                        background: autoRotate ? palette.vpBtnActiveBg : palette.vpBtnBg,
                        border: `1px solid ${autoRotate ? palette.vpBtnActiveBorder : palette.vpBtnBorder}`,
                        color: autoRotate ? palette.vpBtnActiveText : palette.vpBtnText, fontSize: 14, cursor: 'pointer',
                      }}
                      title={autoRotate ? 'Auto-rotate ON' : 'Auto-rotate OFF'}
                    >{autoRotate ? '\u21BB' : '\u23F8'}</button>
                  </div>
                </div>

                <div style={{ flex: mobileLayout ? '1 1 auto' : '0 0 340px', width: mobileLayout ? undefined : 340, minHeight: 0, display: 'flex', flexDirection: 'column', borderLeft: mobileLayout ? undefined : `1px solid ${palette.divider}`, borderTop: mobileLayout ? `1px solid ${palette.divider}` : undefined }}>
                  {/* The name and the big Select, always in view at the top of the details. */}
                  <div style={{ flex: '0 0 auto', padding: mobileLayout ? 8 : 18, paddingBottom: mobileLayout ? 8 : 14, borderBottom: `1px solid ${palette.divider}`, background: palette.stickyBg }}>
                    <p style={{ margin: 0, fontSize: mobileLayout ? 13 : 18, color: palette.titleColor, fontFamily: palette.titleFont, fontVariant: palette.titleSmallCaps ? 'small-caps' : undefined, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{previewAvatar.name}</p>
                    <button
                      data-avatar-select
                      onClick={() => { void handleSelect(previewAvatar) }}
                      disabled={saving || isSameAvatarUrl(currentAvatarUrl, previewAvatar)}
                      style={{
                        width: '100%',
                        marginTop: mobileLayout ? 6 : 10,
                        padding: mobileLayout ? '10px 0' : '14px 0',
                        borderRadius: 10,
                        border: `1px solid ${isSameAvatarUrl(currentAvatarUrl, previewAvatar) ? palette.selectedBorder : palette.selectBorder}`,
                        background: isSameAvatarUrl(currentAvatarUrl, previewAvatar)
                          ? palette.selectedBg
                          : palette.selectBg,
                        boxShadow: isSameAvatarUrl(currentAvatarUrl, previewAvatar) ? 'none' : palette.selectShadow,
                        color: isSameAvatarUrl(currentAvatarUrl, previewAvatar) ? palette.selectedText : palette.selectText,
                        fontSize: mobileLayout ? 13 : 17,
                        fontWeight: 800,
                        letterSpacing: '0.04em',
                        cursor: isSameAvatarUrl(currentAvatarUrl, previewAvatar) ? 'default' : 'pointer',
                      }}
                    >
                      {isSameAvatarUrl(currentAvatarUrl, previewAvatar) ? '✓ This is your avatar' : saving ? 'Saving…' : `Choose ${previewAvatar.name}`}
                    </button>
                  </div>
                <div style={{ flex: '1 1 auto', minHeight: 0, padding: mobileLayout ? 8 : 18, overflowY: 'auto' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: mobileLayout ? 8 : 18 }}>
                    <div>
                      <p style={{ display: mobileLayout ? 'none' : undefined, margin: '4px 0 12px', fontSize: 10, color: palette.muted, fontFamily: 'monospace' }}>
                        {avatarUrlOf(previewAvatar)}
                      </p>

                      {/* The avatar's numbers, a two-column table nothing is cut off in (25 Nov). */}
                      <table data-avatar-facts style={{ width: '100%', borderCollapse: 'collapse', margin: mobileLayout ? '6px 0 8px' : '0 0 14px', fontSize: mobileLayout ? 10 : 12 }}>
                        <tbody>
                          {([
                            ['Triangles', previewStats?.triangles?.toLocaleString()],
                            ['Vertices', previewStats?.vertices?.toLocaleString()],
                            ['Size', previewStats ? `${previewStats.dimensions.w} × ${previewStats.dimensions.h} × ${previewStats.dimensions.d}` : undefined],
                            [previewAvatar.source === 'conjured' ? 'GLB file' : 'VRM file', formatVrmSize(previewSizeBytes)],
                            ['Bones', previewStats?.boneCount?.toLocaleString()],
                          ] as Array<[string, string | undefined]>).map(([label, value]) => (
                            <tr key={label} style={{ borderBottom: `1px solid ${palette.divider}` }}>
                              <td style={{ padding: mobileLayout ? '3px 8px 3px 0' : '5px 12px 5px 0', color: palette.label, textTransform: 'uppercase', letterSpacing: '0.08em', fontSize: mobileLayout ? 8 : 10, whiteSpace: 'nowrap', width: '1%' }}>{label}</td>
                              <td style={{ padding: mobileLayout ? '3px 0' : '5px 0', color: palette.text, fontWeight: 600, wordBreak: 'break-word' }}>{value || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                    </div>

                  </div>

                  {/* ═══ Animation selector (ported from Joystick) ═══ */}
                  {!mobileLayout && (
                    <>
                  <GaitPicker previewing={animationId} onPreview={setAnimationId} palette={palette} />
                  <div style={{ marginTop: 18, padding: 12, borderRadius: 12, background: palette.sectionBg, border: `1px solid ${palette.sectionBorder}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <span style={{ fontSize: 10, color: palette.label, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>
                        {'\u{1F3AC}'} Animation
                      </span>
                      {animationId && (
                        <button
                          onClick={() => setAnimationId(null)}
                          style={{
                            background: palette.stopBg,
                            border: `1px solid ${palette.stopBorder}`,
                            color: palette.stopText,
                            fontSize: 9,
                            fontFamily: 'monospace',
                            padding: '2px 8px',
                            borderRadius: 999,
                            cursor: 'pointer',
                          }}
                        >
                          ■ stop
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                      {[...ANIM_CATEGORIES, ...(reviewClips.length ? [{ id: 'review' as AnimCategory, label: `Review ${ratedCount}/${reviewClips.length}`, icon: '⭐' }] : [])].map(cat => (
                        <button
                          key={cat.id}
                          onClick={() => setAnimCategory(cat.id)}
                          style={{
                            fontSize: 9,
                            padding: '3px 8px',
                            borderRadius: 6,
                            fontFamily: 'monospace',
                            cursor: 'pointer',
                            background: animCategory === cat.id ? palette.chipActiveBg : palette.chipBg,
                            color: animCategory === cat.id ? palette.chipActiveText : palette.chipText,
                            border: `1px solid ${animCategory === cat.id ? palette.chipActiveBorder : palette.chipBorder}`,
                          }}
                        >
                          {cat.icon} {cat.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>
                      {filteredAnims.map(anim => {
                        const isActive = animationId === anim.id
                        return (
                          <button
                            key={anim.id}
                            onClick={() => setAnimationId(anim.id)}
                            style={{
                              fontSize: 10,
                              padding: '5px 8px',
                              borderRadius: 6,
                              fontFamily: 'monospace',
                              cursor: 'pointer',
                              textAlign: 'left',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              background: isActive ? palette.chipActiveBg : palette.chipBg,
                              color: isActive ? palette.chipActiveText : palette.chipText,
                              border: `1px solid ${isActive ? palette.chipActiveBorder : palette.chipBorder}`,
                            }}
                            title={anim.label}
                          >
                            {isActive ? '▶ ' : ''}{anim.label}
                            {anim.category === 'review' && (() => {
                              const rating = reviewClips.find(clip => clip.id === anim.id)?.rating
                              return rating === null || rating === undefined ? null : <span style={{ color: rating ? palette.ratingStar : palette.ratingNo }}>{rating ? ` ${'★'}${rating}` : ' ✕'}</span>
                            })()}
                          </button>
                        )
                      })}
                    </div>
                    {animCategory === 'review' && (
                      <div style={{ marginTop: 10, fontSize: 10, color: palette.muted, fontFamily: 'monospace' }}>
                        {reviewing ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            <span style={{ color: palette.text, marginRight: 4 }}>Rate {reviewing.label}:</span>
                            {[0, 1, 2, 3, 4, 5].map(value => (
                              <button
                                key={value}
                                onClick={() => rateClip(reviewing.id, value)}
                                title={value === 0 ? 'No: leave it out' : `${value} of 5`}
                                style={{
                                  fontSize: 11, padding: '3px 8px', borderRadius: 6, cursor: 'pointer', fontFamily: 'monospace',
                                  background: reviewing.rating === value ? palette.ratingActiveBg : palette.ratingBg,
                                  color: value === 0 ? palette.ratingNo : palette.ratingStar,
                                  border: `1px solid ${reviewing.rating === value ? palette.ratingActiveBorder : palette.chipBorder}`,
                                }}
                              >
                                {value === 0 ? 'No' : '★'.repeat(value)}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span>Dances from the CMU motion-capture pack (free to ship, never sold). Pick one, rate it 1 to 5 or No; the next one starts. {ratedCount}/{reviewClips.length} rated.</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ═══ Voice + lipsync play button ═══ */}
                  <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: palette.sectionBg, border: `1px solid ${palette.sectionBorder}` }}>
                    <div style={{ fontSize: 10, color: palette.label, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, marginBottom: 8 }}>
                      {'\u{1F399}\uFE0F'} Voice Line · TTS + Lipsync
                    </div>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <button
                        onClick={() => { void handlePlayVoice() }}
                        style={{
                          padding: '7px 14px',
                          borderRadius: 8,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          background: voicePlaying ? palette.stopBg : palette.voiceBg,
                          color: voicePlaying ? palette.stopText : palette.voiceText,
                          border: `1px solid ${voicePlaying ? palette.stopBorder : palette.voiceBorder}`,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {voicePlaying ? '■ stop' : '▶ play voice'}
                      </button>
                      <div style={{ fontSize: 11, color: palette.text, fontStyle: 'italic', lineHeight: 1.3 }}>
                        &ldquo;{VOICE_LINE}&rdquo;
                      </div>
                    </div>
                    {voiceError && (
                      <div style={{ marginTop: 8, fontSize: 10, color: palette.ratingNo, fontFamily: 'monospace' }}>
                        {voiceError}
                      </div>
                    )}
                  </div>
                    </>
                  )}
                </div>
                </div>
              </div>
            ) : (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: mobileLayout ? 10 : 20,
                  textAlign: 'center',
                }}
              >
                <p style={{ fontSize: mobileLayout ? 11 : 12, color: palette.muted, lineHeight: 1.6 }}>
                  Click an avatar to preview.
                  <br />
                  Double-click to select instantly.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
