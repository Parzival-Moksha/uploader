import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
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

/**
 * Apply scene IBL (`scene.environment`) across a VRM or humanoid-GLB avatar:
 * - Swaps MToonMaterial / MeshBasicMaterial (which ignore `scene.environment`) to MeshStandardMaterial.
 * - Attaches `environment` and intensity to existing Standard/Physical materials.
 * - Returns created materials, deduplicated replaced materials, and mesh swap records for callers that gate swaps behind shader precompilation.
 */
export function applyVrmIblMaterials(
  vrm: VRM,
  environment: THREE.Texture,
  options: ApplyVrmIblOptions = {},
): ApplyVrmIblResult {
  const { disposeReplaced = false, borrowedEnvMaps } = options
  borrowedEnvMaps?.add(environment)

  const created: THREE.MeshStandardMaterial[] = []
  const replacedSet = new Set<THREE.Material>()
  const swaps: VrmMaterialSwap[] = []
  const standardIntensity = isHumanoidGLBVRM(vrm)
    ? HUMANOID_GLB_ENVMAP_INTENSITY
    : DEFAULT_VRM_ENVMAP_INTENSITY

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
          envMapIntensity: DEFAULT_VRM_ENVMAP_INTENSITY,
          side: m.side ?? THREE.FrontSide,
          transparent: m.transparent ?? false,
          opacity: m.opacity ?? 1,
          alphaTest: m.alphaTest ?? 0,
        })
        std.needsUpdate = true
        created.push(std)
        replacedSet.add(mat)
        swapped = true
        return std
      }
      if ('envMap' in mat) {
        const lit = mat as THREE.MeshStandardMaterial
        lit.envMap = environment
        lit.envMapIntensity = standardIntensity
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
