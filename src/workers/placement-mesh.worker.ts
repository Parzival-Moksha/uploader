import { BufferAttribute, BufferGeometry } from 'three'
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh'

export interface PlacementMeshData {
  positions: Float32Array
  indices: Uint16Array | Uint32Array
}

self.onmessage = ({ data }: MessageEvent<PlacementMeshData>) => {
  try {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(data.positions, 3))
    geometry.setIndex(new BufferAttribute(data.indices, 1))
    const options = { indirect: true, setBoundingBox: false }
    // v0.7.8 includes the indirect triangle order at runtime.
    const packed = MeshBVH.serialize(new MeshBVH(geometry, options), { cloneBuffers: false }) as SerializedBVH & { indirectBuffer: Uint32Array | Uint16Array }
    const transfers = [...packed.roots, packed.index.buffer, packed.indirectBuffer.buffer] as ArrayBuffer[]
    self.postMessage(packed, { transfer: transfers })
  } catch {
    self.postMessage(null)
  }
}
