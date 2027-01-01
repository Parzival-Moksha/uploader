import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
import { wearsFade } from '../village/body-fade'
import { skyBringsLight } from '../sky-backgrounds'
import { keepColours } from './avatar-colours'
import { worldSkyLight } from './environment-intensity-sync'
import { HUMANOID_GLB_ENVMAP_INTENSITY, isHumanoidGLBVRM } from './glb-humanoid-vrm'

export interface VrmMaterialSwap {
  mesh: THREE.Mesh
  before: THREE.Material | THREE.Material[]
  after: THREE.Material | THREE.Material[]
}

export interface ApplyVrmIblOptions {
  /** Dispose replaced MToon/Basic materials immediately instead of returning them for deferred disposal. */
  disposeReplaced?: boolean
  /** Track borrowed environment textures so teardown never disposes the world's shared HDRI. */
  borrowedEnvMaps?: WeakSet<THREE.Texture> | Set<THREE.Texture> | null
}

export interface ApplyVrmIblResult {
  created: THREE.MeshStandardMaterial[]
  replaced: THREE.Material[]
  swaps: VrmMaterialSwap[]
}

interface LegacyMToonLike {
  type?: string
  isMToonMaterial?: boolean
  map?: THREE.Texture | null
  normalMap?: THREE.Texture | null
  emissiveMap?: THREE.Texture | null
  emissive?: THREE.Color
  color?: THREE.Color
  side?: THREE.Side
  transparent?: boolean
  opacity?: number
  alphaTest?: number
  envMap?: THREE.Texture | null
  envMapIntensity?: number
  uniforms?: Record<string, { value?: THREE.Texture | null } | undefined>
}

const DEFAULT_VRM_ENVMAP_INTENSITY = 1.2

/** Whether a body still wears a material that takes no light from the sky (what applyVrmIblMaterials replaces). */
export function wearsUnlitLook(vrm: VRM): boolean {
  let found = false
  vrm.scene.traverse(child => {
    const worn = (child as THREE.Mesh).isMesh ? (child as THREE.Mesh).material : null
    for (const mat of Array.isArray(worn) ? worn : [worn]) {
      const m = mat as LegacyMToonLike | null
      found ||= Boolean(m && (m.type === 'MToonMaterial' || m.type === 'MeshBasicMaterial' || m.isMToonMaterial))
    }
  })
  return found
}

/**
 * Apply scene IBL (`scene.environment`) across a VRM or humanoid-GLB avatar:
 * - Swaps MToonMaterial / MeshBasicMaterial (which ignore `scene.environment`) to MeshStandardMaterial.
 * - Attaches `environment` and intensity to existing Standard/Physical materials.
 * - With `environment` null (the sky's light is still on its way) the new materials carry none of their own: three lights
 *   them with `scene.environment` as soon as that is there.
 * - Returns created materials, deduplicated replaced materials, and mesh swap records for callers that gate swaps behind shader precompilation.
 */
export function applyVrmIblMaterials(
  vrm: VRM,
  environment: THREE.Texture | null,
  options: ApplyVrmIblOptions = {},
): ApplyVrmIblResult {
  const { disposeReplaced = false, borrowedEnvMaps } = options
  if (environment) borrowedEnvMaps?.add(environment)

  const created: THREE.MeshStandardMaterial[] = []
  const replacedSet = new Set<THREE.Material>()
  const swaps: VrmMaterialSwap[] = []
  // The world's own light where it is known: environment-intensity-sync.ts sets every body to it anyway, only later.
  const known = worldSkyLight()
  const standardIntensity = known ?? (isHumanoidGLBVRM(vrm)
    ? HUMANOID_GLB_ENVMAP_INTENSITY
    : DEFAULT_VRM_ENVMAP_INTENSITY)

  vrm.scene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return
    const mesh = child as THREE.Mesh
    const before = mesh.material
    if (!before) return

    const isArray = Array.isArray(before)
    const mats = isArray ? before : [before]
    let swapped = false

    const newMats = mats.map((mat) => {
      if (!mat) return mat
      const m = mat as unknown as LegacyMToonLike
      if (m.type === 'MToonMaterial' || m.type === 'MeshBasicMaterial' || m.isMToonMaterial) {
        const std = new THREE.MeshStandardMaterial({
          map: m.map || m.uniforms?.map?.value || null,
          normalMap: m.normalMap || m.uniforms?.normalMap?.value || null,
          emissiveMap: m.emissiveMap || m.uniforms?.emissiveMap?.value || null,
          emissive: m.emissive || new THREE.Color(0x000000),
          color: m.color || new THREE.Color(0xffffff),
          roughness: 0.8,
          metalness: 0.0,
          envMap: environment,
          envMapIntensity: known ?? DEFAULT_VRM_ENVMAP_INTENSITY,
          side: m.side ?? THREE.FrontSide,
          transparent: m.transparent ?? false,
          opacity: m.opacity ?? 1,
          alphaTest: m.alphaTest ?? 0,
        })
        keepColours(std)
        std.needsUpdate = true
        created.push(std)
        replacedSet.add(mat)
        swapped = true
        return std
      }
      if ('envMap' in mat) {
        const lit = mat as THREE.MeshStandardMaterial
        if (environment) lit.envMap = environment
        lit.envMapIntensity = standardIntensity
        keepColours(lit)
        lit.needsUpdate = true
      }
      return mat
    })

    if (swapped) {
      const after = isArray ? newMats : newMats[0]
      mesh.material = after
      swaps.push({ mesh, before, after })
    }
  })

  const replaced = Array.from(replacedSet)
  if (disposeReplaced) {
    for (const mat of replaced) {
      try {
        mat.dispose()
      } catch {}
    }
  }

  return { created, replaced, swaps }
}

/** The longest a body keeps its old look while the new one's shaders are made. */
const NEW_LOOK_MAX_MS = 8000
/** Which change of a body is the latest: an older one that finishes late must not undo it. */
const latestLook = new WeakMap<VRM, object>()

/** How often a change that waits for a fade looks whether it is over. */
const FADE_LOOK_MS = 50

/**
 * For a body that is not on stage yet: the new look at once, so whatever fades it in fades the new one. The new materials
 * go to `keep`, for the caller to dispose with the body. False, and nothing changed, while a fade holds the body.
 * `environment` null: the world's sky light is still on its way, and lights the body together with everything else.
 */
export function applyVrmIblBeforeShown(
  vrm: VRM,
  environment: THREE.Texture | null,
  keep: THREE.Material[],
  borrowedEnvMaps?: ApplyVrmIblOptions['borrowedEnvMaps'],
): boolean {
  if (fading(vrm)) return false
  keep.push(...applyVrmIblMaterials(vrm, environment, { disposeReplaced: true, borrowedEnvMaps }).created)
  return true
}

/**
 * A body of the world before it is on stage: lit by the sky's light, or dressed for one that is still on its way. The
 * light then lights all bodies by itself; changed one by one when it came in, forty of them in one frame stopped the
 * picture for up to a second (28 Dec). False: this sky brings no light, or a fade holds the body.
 */
export function dressVrmForSky(vrm: VRM, light: THREE.Texture | null, skyId: string | null | undefined, keep: THREE.Material[]): boolean {
  return Boolean(light || skyBringsLight(skyId)) && applyVrmIblBeforeShown(vrm, light, keep)
}

/**
 * The sky's light has come to a body dressed for it: it keeps that light as its own, like every other body, so a later
 * sky without light does not leave it dark. The scene already gives it the same light, so no shader is made again.
 * False while a fade holds the body: it wears the fade's copies, and its own materials come back without the light.
 */
export function keepSkyLight(vrm: VRM, light: THREE.Texture): boolean {
  if (fading(vrm)) return false
  vrm.scene.traverse(child => {
    const worn = (child as THREE.Mesh).isMesh ? (child as THREE.Mesh).material : null
    for (const mat of Array.isArray(worn) ? worn : [worn]) {
      const lit = mat as THREE.MeshStandardMaterial | null
      if (lit?.isMeshStandardMaterial && !lit.envMap) lit.envMap = light
    }
  })
  return true
}

function fading(vrm: VRM): boolean {
  let found = false
  vrm.scene.traverse(child => { found ||= (child as THREE.Mesh).isMesh && wearsFade(child as THREE.Mesh) })
  return found
}

/** Resolves true once no fade holds the body's materials, false when another change or the body's end came first. */
async function afterFade(vrm: VRM, mine: object): Promise<boolean> {
  while (latestLook.get(vrm) === mine && fading(vrm)) await new Promise(resolve => setTimeout(resolve, FADE_LOOK_MS))
  return latestLook.get(vrm) === mine
}

/** The body is being unloaded: a look still on its way is thrown away, not put on. */
export function dropPendingVrmLook(vrm: VRM): void { latestLook.delete(vrm) }

/**
 * The same change of materials for a body that is on screen: it keeps its old look until `prepare` says the new one is
 * ready. Changed at once, the player's body stopped the picture for 0.3 to 0.4 s when the sky's light came in (27 Dec).
 * While a talk fades the body (body-fade.ts) nothing is changed: the fade ends by putting back what it found.
 */
export function applyVrmIblWhenReady(
  vrm: VRM,
  environment: THREE.Texture,
  /** `keep`: the new materials are added here, for a caller that disposes them with the body. */
  options: Pick<ApplyVrmIblOptions, 'borrowedEnvMaps'> & { keep?: THREE.Material[] },
  prepare: (body: THREE.Object3D) => Promise<unknown>,
): Promise<void> {
  const mine = {}
  latestLook.set(vrm, mine)
  const change = (): Promise<void> => {
    const { created, replaced, swaps } = applyVrmIblMaterials(vrm, environment, options)
    options.keep?.push(...created)
    if (!swaps.length) return Promise.resolve()
    let ready: Promise<unknown>
    try { ready = prepare(vrm.scene) } catch { ready = Promise.resolve() } // with the new materials in place
    for (const swap of swaps) swap.mesh.material = swap.before
    const longest = new Promise(resolve => setTimeout(resolve, NEW_LOOK_MAX_MS))
    return Promise.race([ready.catch(() => undefined), longest]).then(() => afterFade(vrm, mine)).then(still => {
      if (!still) { created.forEach(mat => mat.dispose()); return }
      const light = worldSkyLight() // it may have changed while the shaders were made
      if (light !== null) created.forEach(mat => { mat.envMapIntensity = light })
      for (const swap of swaps) swap.mesh.material = swap.after
      replaced.forEach(mat => mat.dispose())
    })
  }
  return fading(vrm) ? afterFade(vrm, mine).then(still => (still ? change() : undefined)) : change()
}
