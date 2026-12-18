import * as THREE from 'three'
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh'
import type { PlacementMeshData } from '../../workers/placement-mesh.worker'

const MIN_INDEXED_TRIANGLES = 30_000

function denseStaticBuffers(geometry: THREE.BufferGeometry) {
  const index = geometry.getIndex()
  if (!index || index.count < MIN_INDEXED_TRIANGLES * 3 || !(index.array instanceof Uint16Array || index.array instanceof Uint32Array)) return
  const position = geometry.getAttribute('position')
  if (!position || !('isBufferAttribute' in position) || !(position.array instanceof Float32Array) || position.itemSize !== 3) return
  if (geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count || geometry.morphAttributes.position?.length) return
  return { index, position, indices: index.array, positions: position.array }
}

interface CachedIndex {
  index: THREE.BufferAttribute
  position: THREE.BufferAttribute
  indexVersion: number
  positionVersion: number
  tree?: MeshBVH
}

const cache = new WeakMap<THREE.BufferGeometry, CachedIndex>()
let worker: Worker | null | undefined
let building = false
const inverse = new THREE.Matrix4()
const localRay = new THREE.Ray()

function startIndex(geometry: THREE.BufferGeometry, buffers: NonNullable<ReturnType<typeof denseStaticBuffers>>) {
  if (building || worker === null || typeof Worker === 'undefined') return
  const entry: CachedIndex = {
    index: buffers.index,
    position: buffers.position,
    indexVersion: buffers.index.version,
    positionVersion: buffers.position.version,
  }
  cache.set(geometry, entry)
  try {
    worker ??= new Worker(new URL('../../workers/placement-mesh.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => {
      worker?.terminate()
      worker = null
      building = false
    }
    worker.onmessage = ({ data }: MessageEvent<SerializedBVH | null>) => {
      building = false
      if (data) entry.tree = MeshBVH.deserialize(data, geometry, { setIndex: false })
      if (worker) worker.onmessage = null
    }
    // Keep the renderer's buffers attached and bound how many copies can be in flight.
    const data: PlacementMeshData = { positions: buffers.positions.slice(), indices: buffers.indices.slice() }
    building = true
    worker.postMessage(data, [data.positions.buffer, data.indices.buffer])
  } catch {
    worker?.terminate()
    worker = null
    building = false
  }
}

/** Use the cached triangle index for a plain mesh. The caller keeps its native raycast as a cold or unsupported fallback. */
export function raycastPlacementMesh(mesh: THREE.Mesh, raycaster: THREE.Raycaster, hits: THREE.Intersection[]): boolean {
  if (Array.isArray(mesh.material) || (mesh as THREE.InstancedMesh).isInstancedMesh || mesh.type !== 'Mesh') return false
  const { geometry } = mesh
  const buffers = denseStaticBuffers(geometry)
  if (!buffers) return false
  const entry = cache.get(geometry)
  const current = entry && entry.index === buffers.index && entry.position === buffers.position
    && entry.indexVersion === buffers.index.version && entry.positionVersion === buffers.position.version
  localRay.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
  if (localRay.direction.lengthSq() === 0) return false
  if (current && entry.tree) {
    // Check every hit on this ray. The closest triangle may be a wall or an underside.
    const localHits = entry.tree.raycast(localRay, mesh.material.side)
    localHits.sort((a, b) => a.distance - b.distance || (a.faceIndex ?? 0) - (b.faceIndex ?? 0))
    for (const hit of localHits) {
      hit.point.applyMatrix4(mesh.matrixWorld)
      hit.distance = hit.point.distanceTo(raycaster.ray.origin)
      if (hit.distance < raycaster.near || hit.distance > raycaster.far) continue
      hit.object = mesh
      hits.push(hit)
    }
    return true
  }
  // The native raycast still owns cold hits. Favor meshes the current ray may actually hit.
  if (!current && (!geometry.boundingBox || localRay.intersectsBox(geometry.boundingBox))) startIndex(geometry, buffers)
  return false
}
