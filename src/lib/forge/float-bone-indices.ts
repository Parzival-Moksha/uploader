// Bone numbers as decimal numbers (27 Dec: five to seven frames of 100 to 180 ms on the first run through Oasis Dusk).
// A model file stores which bones move a corner as whole numbers (8 or 16 bit), and the shader reads them as decimals.
// Windows draws through Direct3D, which cannot feed one as the other: at the first draw the driver compiled the whole
// shader a second time for that body, long after it had been reported ready. Measured on the owner's graphics card:
// 42 to 55 ms a body (66 to 75 with face shapes), against 2 to 7 ms with decimals. Costs 8 to 12 bytes a corner.
// Import this before the first model loads.

import { BufferAttribute, SkinnedMesh, type BufferGeometry } from 'three'

/** Rewrites a geometry's bone numbers as 32-bit decimals; true when it did (once per geometry). */
export function floatBoneIndices(geometry: BufferGeometry): boolean {
  const source = geometry.getAttribute('skinIndex')
  if (!source || source.itemSize !== 4 || source.array instanceof Float32Array) return false
  const values = new Float32Array(source.count * 4)
  for (let i = 0; i < source.count; i++) {
    values[i * 4] = source.getX(i)
    values[i * 4 + 1] = source.getY(i)
    values[i * 4 + 2] = source.getZ(i)
    values[i * 4 + 3] = source.getW(i)
  }
  geometry.setAttribute('skinIndex', new BufferAttribute(values, 4))
  return true
}

// Every loader and every copy of a body ties its mesh to a skeleton with bind(), before the first draw.
type Bind = SkinnedMesh['bind']
const proto = SkinnedMesh.prototype as unknown as { bind: Bind; __oasisFloatBones?: boolean }
if (!proto.__oasisFloatBones) {
  proto.__oasisFloatBones = true
  const bind = proto.bind
  proto.bind = function (this: SkinnedMesh, ...args: Parameters<Bind>) {
    if (this.geometry) floatBoneIndices(this.geometry)
    return bind.apply(this, args)
  }
}
