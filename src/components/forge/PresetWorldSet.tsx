'use client'

// Renders the real 3D architectural world set for the active PowerPoint look (order 1931).
// Uses shipped GLB/GLTF models cached via drei's useGLTF, instanced via THREE.InstancedMesh
// wherever a model repeats so dense multi-layered scenery and full horizon rims stay fast,
// with zero selection raycasts, zero walk-blocking colliders, and zero added dynamic lights.

import { Component, Suspense, useEffect, useMemo, type ReactNode } from 'react'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'

import type { WorldSetProp } from '@/lib/powerpoint-world-sets'

type MaterialHint = WorldSetProp['materialOverride']

const noopRaycast: THREE.Object3D['raycast'] = () => {}

const reflectiveWaterMat = new THREE.MeshStandardMaterial({
  color: '#236480',
  emissive: '#14384a',
  emissiveIntensity: 0.42,
  metalness: 0.28,
  roughness: 0.14,
  transparent: true,
  opacity: 0.92,
})

const cyberDeckMat = new THREE.MeshStandardMaterial({
  color: '#23293d',
  emissive: '#0e172e',
  emissiveIntensity: 0.35,
  metalness: 0.35,
  roughness: 0.45,
})

const neonWindowGlassMat = new THREE.MeshStandardMaterial({
  color: '#6ce2ff',
  emissive: '#38c8ff',
  emissiveIntensity: 1.45,
  metalness: 0.15,
  roughness: 0.2,
})

class ModelGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function adaptSingleMaterial(
  mat: THREE.Material,
  geometry: THREE.BufferGeometry,
  hint: MaterialHint,
  owned: THREE.Material[],
): THREE.Material {
  if (hint === 'reflective-water') return reflectiveWaterMat
  if (hint === 'cyber-deck') return cyberDeckMat

  const std = mat as THREE.MeshStandardMaterial
  const name = (mat.name || '').toLowerCase()
  const needsVertexColor = Boolean(geometry?.attributes?.color && 'vertexColors' in std && !std.vertexColors)

  if (hint === 'neon-glow') {
    const isLight = name === 'light' || name.includes('emissive') || name.includes('glow')
    const hasEmissive = Boolean(
      std.emissive && (std.emissive.r > 0.02 || std.emissive.g > 0.02 || std.emissive.b > 0.02 || std.emissiveMap),
    )
    const isScreen = name.includes('screen') || name.includes('sign')
    if (isLight || hasEmissive || isScreen || needsVertexColor) {
      const cloned = std.clone()
      if (isLight) {
        cloned.color = new THREE.Color('#80f4ff')
        cloned.emissive = new THREE.Color('#42e8ff')
        cloned.emissiveIntensity = 2.8
      } else if (hasEmissive) {
        cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity || 1, 2.35)
      } else if (isScreen) {
        cloned.emissive = new THREE.Color('#2ad4ff')
        cloned.emissiveIntensity = 1.4
      }
      if (needsVertexColor) cloned.vertexColors = true
      cloned.needsUpdate = true
      owned.push(cloned)
      return cloned
    }
    return mat
  }

  if (hint === 'neon-skyline') {
    if (name.includes('glass') || name.includes('window')) return neonWindowGlassMat
    const cloned = std.clone()
    cloned.color = new THREE.Color('#5a5488')
    cloned.emissive = new THREE.Color('#1a1538')
    cloned.emissiveIntensity = 0.55
    if (needsVertexColor) cloned.vertexColors = true
    cloned.needsUpdate = true
    owned.push(cloned)
    return cloned
  }

  if (hint === 'warm-dusk-foliage') {
    if (name.includes('foliage') || name.includes('leaves')) {
      const cloned = std.clone()
      cloned.color = cloned.color ? cloned.color.clone().multiply(new THREE.Color('#e6a85c')) : new THREE.Color('#c6924a')
      cloned.emissive = new THREE.Color('#321e0a')
      cloned.emissiveIntensity = 0.28
      if (needsVertexColor) cloned.vertexColors = true
      cloned.needsUpdate = true
      owned.push(cloned)
      return cloned
    }
    if (needsVertexColor) {
      const cloned = std.clone()
      cloned.vertexColors = true
      cloned.needsUpdate = true
      owned.push(cloned)
      return cloned
    }
    return mat
  }

  if (hint === 'vault-lit') {
    const cloned = std.clone()
    if (name.includes('lantern') || name.includes('amber')) {
      cloned.emissive = new THREE.Color('#ffcb6b')
      cloned.emissiveIntensity = 2.4
    } else if (name.includes('cyan') || name.includes('glow')) {
      cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity || 1, 2.0)
    } else if (name.includes('brass')) {
      cloned.emissive = new THREE.Color('#5a431c')
      cloned.emissiveIntensity = 0.55
    } else {
      // Lift stone/limestone/paving surfaces gently so the Halliday vault reads clearly under starlight
      cloned.emissive = new THREE.Color('#38304c')
      cloned.emissiveIntensity = 0.48
    }
    if (needsVertexColor) cloned.vertexColors = true
    cloned.needsUpdate = true
    owned.push(cloned)
    return cloned
  }

  if (needsVertexColor) {
    const cloned = std.clone()
    cloned.vertexColors = true
    cloned.needsUpdate = true
    owned.push(cloned)
    return cloned
  }
  return mat
}

export function buildBatchedGroup(
  source: THREE.Object3D,
  items: readonly WorldSetProp[],
  hint: MaterialHint,
): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group()
  group.userData = { notSolid: true, isPresetSet: true }
  const disposables: Array<{ dispose: () => void }> = []
  const ownedMaterials: THREE.Material[] = []

  source.updateMatrixWorld(true)
  const rootInverse = source.matrixWorld.clone().invert()

  interface StaticSubMesh {
    geometry: THREE.BufferGeometry
    material: THREE.Material
    localMatrix: THREE.Matrix4
  }

  const staticParts: StaticSubMesh[] = []
  let canInstance = items.length >= 2

  if (canInstance) {
    source.traverse(child => {
      if (!canInstance) return
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        canInstance = false
        return
      }
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        if (Array.isArray(mesh.material) || !mesh.geometry) {
          canInstance = false
          return
        }
        const localMatrix = rootInverse.clone().multiply(mesh.matrixWorld)
        const material = adaptSingleMaterial(mesh.material, mesh.geometry, hint, ownedMaterials)
        staticParts.push({ geometry: mesh.geometry, material, localMatrix })
      }
    })
  }

  if (canInstance && staticParts.length > 0) {
    const worldMat = new THREE.Matrix4()
    const instanceMat = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const yAxis = new THREE.Vector3(0, 1, 0)

    for (const part of staticParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length)
      inst.raycast = noopRaycast
      inst.castShadow = false
      inst.receiveShadow = false
      inst.frustumCulled = false
      inst.userData = { notSolid: true, isPresetSet: true }

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]
        pos.set(item.position[0], item.position[1], item.position[2])
        quat.setFromAxisAngle(yAxis, item.yaw)
        scale.set(item.scale[0], item.scale[1], item.scale[2])
        worldMat.compose(pos, quat, scale)
        instanceMat.multiplyMatrices(worldMat, part.localMatrix)
        inst.setMatrixAt(i, instanceMat)
      }
      inst.instanceMatrix.needsUpdate = true
      group.add(inst)
      disposables.push(inst)
    }
    for (const mat of ownedMaterials) disposables.push(mat)
    return { group, disposables }
  }

  // Singleton or multi-material fallback
  for (const item of items) {
    const clone = source.clone(true)
    clone.position.set(item.position[0], item.position[1], item.position[2])
    clone.rotation.set(0, item.yaw, 0)
    clone.scale.set(item.scale[0], item.scale[1], item.scale[2])
    clone.traverse(child => {
      child.userData = { notSolid: true, isPresetSet: true }
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        mesh.raycast = noopRaycast
        mesh.castShadow = false
        mesh.receiveShadow = false
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(m => (m ? adaptSingleMaterial(m, mesh.geometry, hint, ownedMaterials) : m))
        } else if (mesh.material) {
          mesh.material = adaptSingleMaterial(mesh.material, mesh.geometry, hint, ownedMaterials)
        }
      }
    })
    group.add(clone)
  }
  for (const mat of ownedMaterials) disposables.push(mat)
  return { group, disposables }
}

function LoadedModelGroup({ path, items }: { path: string; items: readonly WorldSetProp[] }) {
  const { scene } = useGLTF(path)
  const built = useMemo(() => {
    const byHint = new Map<MaterialHint, WorldSetProp[]>()
    for (const item of items) {
      const key = item.materialOverride
      const bucket = byHint.get(key)
      if (bucket) bucket.push(item)
      else byHint.set(key, [item])
    }
    const root = new THREE.Group()
    root.userData = { notSolid: true, isPresetSet: true }
    const disposables: Array<{ dispose: () => void }> = []
    for (const [hint, batch] of byHint.entries()) {
      const part = buildBatchedGroup(scene, batch, hint)
      root.add(part.group)
      disposables.push(...part.disposables)
    }
    return { root, disposables }
  }, [scene, items])

  useEffect(() => {
    return () => {
      for (const item of built.disposables) item.dispose()
    }
  }, [built])

  return <primitive object={built.root} />
}

export function PresetWorldSet({ presetId, props }: { presetId: string; props: readonly WorldSetProp[] }) {
  const gl = useThree(state => state.gl)
  // Unit-test R3F stubs omit domElement; skip GLB network fetches there while keeping scene metadata intact.
  const canLoadModels = Boolean(gl && (gl as { domElement?: unknown }).domElement)

  const grouped = useMemo(() => {
    const byPath = new Map<string, WorldSetProp[]>()
    for (const prop of props) {
      const bucket = byPath.get(prop.glbPath)
      if (bucket) bucket.push(prop)
      else byPath.set(prop.glbPath, [prop])
    }
    return Array.from(byPath.entries())
  }, [props])

  if (!canLoadModels || grouped.length === 0) {
    return <group name="preset-world-set" userData={{ presetId, propCount: props.length }} />
  }

  return (
    <group name="preset-world-set" userData={{ presetId, propCount: props.length }}>
      {grouped.map(([glbPath, items]) => (
        <ModelGuard key={`${presetId}:${glbPath}`}>
          <Suspense fallback={null}>
            <LoadedModelGroup path={glbPath} items={items} />
          </Suspense>
        </ModelGuard>
      ))}
    </group>
  )
}
