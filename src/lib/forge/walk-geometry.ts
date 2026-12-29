import * as THREE from 'three'
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh'

/** One span of a rendered primitive. The input arrays still belong to WebGL.
 * Transforming, unpacking (including normalized quantized data) and building
 * the tree all happen in a worker, in the file's frame, once per source. */
export interface WalkPart {
  position: THREE.TypedArray
  stride: number
  offset: number
  normalized: boolean
  doubleSided?: boolean
  walkOnly?: boolean
  index?: THREE.TypedArray
  start: number
  count: number
  matrix: number[]
}

export interface WalkTree {
  positions: Float32Array
  walkOnly?: Uint8Array
  packed: SerializedBVH
}

export function buildWalkTree(parts: WalkPart[]): WalkTree {
  // Remap each primitive once. A multi-million triangle indexed world
  // otherwise leaves three full positions per triangle on the main thread.
  const count = (p: WalkPart) => Math.floor(p.position.length / p.stride)
  const size = parts.reduce((sum, p) => sum + Math.min(p.count, count(p)), 0)
  const indices = new Uint32Array(parts.reduce((sum, p) => sum + p.count, 0))
  const positions = new Float32Array(size * 3)
  // Only solid_ overrides can contribute non-opaque parts. Vertices are
  // remapped per part and keep their ids when the BVH reorders triangles.
  const walkOnly = parts.some(p => p.walkOnly) ? new Uint8Array(size) : undefined
  const matrix = new THREE.Matrix4(), v = new THREE.Vector3()
  let at = 0, index = 0
  for (const p of parts) {
    matrix.fromArray(p.matrix)
    const source = new THREE.InterleavedBufferAttribute(
      new THREE.InterleavedBuffer(p.position, p.stride), 3, p.offset, p.normalized)
    const first = index, firstVertex = at
    let minY = Infinity, maxY = -Infinity
    const mapped = p.index ? new Uint32Array(count(p)) : null
    for (let i = p.start; i < p.start + p.count; i++) {
      const id = p.index ? p.index[i] : i
      if (id >= source.count) throw new Error('Bad mesh index')
      if (mapped?.[id]) {
        indices[index++] = mapped[id] - 1
        continue
      }
      v.fromBufferAttribute(source, id).applyMatrix4(matrix).toArray(positions, at * 3)
      if (p.doubleSided) {
        minY = Math.min(minY, v.y)
        maxY = Math.max(maxY, v.y)
      }
      indices[index++] = at++
      if (mapped) mapped[id] = at
    }
    if (p.walkOnly) walkOnly?.fill(1, firstVertex, at)
    // A negative determinant reverses triangle winding. Three compensates
    // when it draws the mesh. Do the same for the baked floor rays.
    const mirrored = matrix.determinant() < 0
    // A two-sided level sheet has no separate top face. Wind it upwards,
    // without treating the underside of an enclosed mesh as a floor.
    const sheet = p.doubleSided && maxY - minY < 1e-5
    if (mirrored || sheet) {
      for (let i = first; i < index; i += 3) {
        if (sheet) {
          const a = 3 * indices[i], b = 3 * indices[i+1], c = 3 * indices[i+2]
          const y = (positions[b+2]-positions[a+2]) * (positions[c]-positions[a])
            - (positions[b]-positions[a]) * (positions[c+2]-positions[a+2])
          if (y >= 0) continue
        }
        const tmp = indices[i]
        indices[i] = indices[i + 1]
        indices[i + 1] = tmp
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  const packed = MeshBVH.serialize(new MeshBVH(geometry), { cloneBuffers: false })
  return { positions, packed, walkOnly }
}

export function readWalkTree({ positions, packed, walkOnly }: WalkTree) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (walkOnly) geometry.setAttribute('walkOnly', new THREE.BufferAttribute(walkOnly, 1))
  return MeshBVH.deserialize(packed, geometry)
}
