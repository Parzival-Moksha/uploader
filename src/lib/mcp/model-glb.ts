import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import { COLLAB_AVATAR_LIMITS, extensionAllowed, validateCollabGlb } from '../../../packages/oasis-room-server/src/collab-glb'

// Local models never use the avatar upload/relay. Keep the peer limits unchanged.
export const LOCAL_MODEL_LIMITS = Object.freeze({
  ...COLLAB_AVATAR_LIMITS,
  maxFileBytes: 64 * 1024 * 1024,
  maxJsonChunkBytes: 4 * 1024 * 1024,
  maxTriangles: 2_500_000,
  maxVertices: 5_000_000,
  maxAccessorCount: 8_000_000,
  maxDecodedAccessorBytes: 256 * 1024 * 1024,
})

type Row = Record<string, unknown>
function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why)
}
function record(v: unknown): v is Row { return !!v && typeof v === 'object' && !Array.isArray(v) }
function rows(v: unknown): Row[] {
  if (v === undefined) return []
  check(Array.isArray(v) && v.every(record), 'Invalid GLB list.')
  return v
}
function index(v: unknown, list: Row[]) {
  check(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < list.length, 'Invalid GLB reference.')
  return v
}
function vector(v: unknown, n: number): number[] {
  check(Array.isArray(v) && v.length === n && v.every(Number.isFinite), 'Invalid GLB vector.')
  return v
}

// Three also processes extensions nested on a mesh or material. An agent's extras
// must not turn its scene nodes into Oasis pick proxies or other world objects.
function checkKeys(v: unknown, extras = false): void {
  if (Array.isArray(v)) { for (const child of v) checkKeys(child, extras); return }
  if (!record(v)) return
  for (const [k, child] of Object.entries(v)) {
    check(!['__proto__', 'prototype', 'constructor'].includes(k), 'Invalid GLB key.')
    if (extras) check(!/^oasis/i.test(k), 'Reserved world metadata.')
    if (k === 'extensions') check(record(child) && Object.keys(child).every(extensionAllowed), 'Unknown GLB extension. Please re-export without compression.')
    checkKeys(child, extras || k === 'extras')
  }
}

function clipsFor(g: Row, nodes: Row[], accessors: Row[], meshes: Row[]) {
  const names = new Set<string>()
  let decoded = 0
  for (const clip of rows(g.animations)) {
    // Match GLTFLoader's fallback name for unnamed animations.
    const name = clip.name || 'animation_' + names.size
    check(typeof name === 'string' && name.trim() && name.length <= 256 && !names.has(name), 'Use distinct animation names.')
    names.add(name)
    const samplers = rows(clip.samplers), channels = rows(clip.channels)
    check(channels.length, 'Animation has no channels.')
    for (const { sampler, target } of channels) {
      check(record(target), 'Invalid animation target.')
      const node = nodes[index(target.node, nodes)]
      const s = samplers[index(sampler, samplers)]
      const input = accessors[index(s.input, accessors)], output = accessors[index(s.output, accessors)]
      check(input.type === 'SCALAR' && input.componentType === 5126, 'Animation times need float scalars.')
      check(['LINEAR', 'STEP', 'CUBICSPLINE'].includes(String(s.interpolation ?? 'LINEAR')), 'Invalid animation interpolation.')
      const { path } = target
      check(path === 'rotation' || path === 'translation' || path === 'scale' || path === 'weights', 'Invalid animation path.')
      const weights = path === 'weights'
      const type = weights ? 'SCALAR' : path === 'rotation' ? 'VEC4' : 'VEC3'
      const parts = weights ? rows(meshes[index(node.mesh, meshes)].primitives) : []
      const width = weights ? rows(parts[0]?.targets).length : 1
      const samples = Number(input.count) * (s.interpolation === 'CUBICSPLINE' ? 3 : 1)
      check(width && output.type === type && output.count === samples * width, 'Animation keys do not match the target.')
      // Shared accessors still create a track per channel. Normalized values expand to Float32.
      decoded += 4 * (Number(input.count) + Number(output.count) * (weights ? parts.length : path === 'rotation' ? 4 : 3))
      check(decoded <= LOCAL_MODEL_LIMITS.maxDecodedAccessorBytes, 'Too much decoded animation data.')
    }
  }
  return [...names]
}

/** First run the room's container, image, extension, accessor and memory checks.
 * Then bound the actual node tree and its clips. The avatar stripper drops all animations. */
export function inspectModel(bytes: Buffer) {
  const cap = LOCAL_MODEL_LIMITS
  check(bytes.length <= cap.maxFileBytes, 'GLB exceeds the local file size limit.')
  const result = validateCollabGlb(bytes, cap)
  if (!result.ok) {
    if ((result.step === 6 && /draco|meshopt|basisu|ktx2/i.test(result.why)) ||
        (result.step === 4 && /neither image/.test(result.why))) {
      throw new Error('Draco, meshopt and KTX2 are unsupported. Please re-export without compression.')
    }
    throw new Error(result.why)
  }
  const length = bytes.readUInt32LE(12)
  const g: Row = JSON.parse(bytes.toString('utf8', 20, 20 + length))
  checkKeys(g)
  // GLTFLoader slices each view into a separate buffer, even for overlapping ranges.
  const copied = rows(g.bufferViews).reduce((sum, view) => sum + Number(view.byteLength), 0)
  check(copied <= cap.maxDecodedAccessorBytes, 'Too much buffer view data.')
  check(record(g.asset) && g.asset.version === '2.0', 'Expected glTF 2.0.')
  const bin = rows(g.buffers)[0].byteLength
  check(typeof bin === 'number' && Number.isSafeInteger(bin) && bin > 0 && bytes.length - length - 28 - bin >= 0 &&
    bytes.length - length - 28 - bin < 4 && length % 4 === 0 && bytes.length % 4 === 0, 'Invalid GLB buffer length.')
  const nodes = rows(g.nodes), meshes = rows(g.meshes), scenes = rows(g.scenes), accessors = rows(g.accessors)
  const active = index(g.scene ?? 0, scenes)
  const materials = rows(g.materials)
  const textures = rows(g.textures), images = rows(g.images)
  for (const texture of textures) index(texture.source, images)
  const bounds = new Box3()
  let triangles = 0, vertices = 0
  const meshInfo = meshes.map(mesh => {
    const box = new Box3()
    let tris = 0, verts = 0
    for (const p of rows(mesh.primitives)) {
      check(record(p.attributes), 'Missing vertex attributes.')
      const pos = accessors[index(p.attributes.POSITION, accessors)]
      check(pos.type === 'VEC3', 'Expected XYZ positions.')
      if (p.material !== undefined) index(p.material, materials)
      for (const ref of Object.values(p.attributes)) {
        check(accessors[index(ref, accessors)].count === pos.count, 'Mismatched vertex attribute count.')
      }
      const lo = new Vector3().fromArray(vector(pos.min, 3)), hi = new Vector3().fromArray(vector(pos.max, 3))
      if (pos.normalized) {
        const unit = new Map([[5120, 127], [5121, 255], [5122, 32767], [5123, 65535]]).get(Number(pos.componentType))
        check(unit, 'Invalid normalized positions.')
        lo.divideScalar(unit); hi.divideScalar(unit)
      }
      check(lo.x <= hi.x && lo.y <= hi.y && lo.z <= hi.z, 'Invalid position bounds.')
      box.union(new Box3(lo, hi))
      verts += Number(pos.count)
      const idx = p.indices === undefined ? undefined : accessors[index(p.indices, accessors)]
      if (idx) check(idx.type === 'SCALAR' && [5121, 5123, 5125].includes(Number(idx.componentType)), 'Invalid index accessor.')
      const count = Number((idx ?? pos).count)
      if (p.mode === 4 || p.mode === undefined) tris += Math.floor(count / 3)
      else if (p.mode === 5 || p.mode === 6) tris += Math.max(count - 2, 0)
    }
    return { box, tris, verts, primitives: rows(mesh.primitives).length }
  })
  // Count every occurrence, even if hundreds of nodes share one mesh.
  const seen = new Set<number>()
  let visits = 0, primitiveCopies = 0
  function visit(children: unknown, parent: Matrix4, depth: number) {
    if (children === undefined) return
    check(Array.isArray(children) && depth <= cap.maxJsonDepth, 'Invalid or overly deep node tree.')
    for (const ref of children) {
      check(++visits <= cap.maxNodes, 'Too many scene nodes.')
      const i = index(ref, nodes)
      check(!seen.has(i), 'Repeated child or cycle in scene.')
      seen.add(i)
      const n = nodes[i]
      const matrix = n.matrix !== undefined ? new Matrix4().fromArray(vector(n.matrix, 16)) : new Matrix4().compose(
        new Vector3().fromArray(vector(n.translation ?? [0, 0, 0], 3)),
        new Quaternion().fromArray(vector(n.rotation ?? [0, 0, 0, 1], 4)),
        new Vector3().fromArray(vector(n.scale ?? [1, 1, 1], 3)),
      )
      matrix.premultiply(parent)
      if (n.mesh !== undefined) {
        const info = meshInfo[index(n.mesh, meshes)]
        // Each primitive can become a separate Three object on every node.
        primitiveCopies += info.primitives
        check(primitiveCopies <= cap.maxAccessors, 'Too many primitive instances.')
        triangles += info.tris
        vertices += info.verts
        check(triangles <= cap.maxTriangles && vertices <= cap.maxVertices, 'Too many triangles or vertices including instances.')
        bounds.union(info.box.clone().applyMatrix4(matrix))
      }
      visit(n.children, matrix, depth + 1)
    }
  }
  // Three builds inactive scenes too. Check them with the same aggregate budget,
  // then report the dimensions and draw count of the actual default scene.
  for (const scene of scenes) {
    if (scene === scenes[active]) continue
    seen.clear()
    visit(scene.nodes, new Matrix4(), 0)
  }
  seen.clear()
  bounds.makeEmpty()
  const otherTriangles = triangles, otherVertices = vertices
  visit(scenes[active].nodes, new Matrix4(), 0)
  triangles -= otherTriangles
  vertices -= otherVertices
  const size = bounds.getSize(new Vector3()).toArray()
  check(vertices && !bounds.isEmpty() && size.every(Number.isFinite), 'No renderable model in the default scene.')
  return { bytes: bytes.length, triangles, vertices, size, clips: clipsFor(g, nodes, accessors, meshes) }
}
