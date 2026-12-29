import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { readWalkTree, type WalkPart, type WalkTree } from './walk-geometry'

function opaque(m: THREE.Material) {
  return !m.transparent && m.opacity >= 1 && !m.alphaTest && !(m as THREE.MeshPhysicalMaterial).transmission
}

// Blender can export a constant channel for every child of a moving rig.
// Only varying transforms move a wall. Nonzero cubic tangents can move it
// between equal endpoints.
function changes(track: THREE.KeyframeTrack) {
  if (track.times.length < 2) return false
  const size = track.getValueSize()
  const cubic = (track as THREE.KeyframeTrack & {
    createInterpolant?: { isInterpolantFactoryMethodGLTFCubicSpline?: boolean }
  }).createInterpolant?.isInterpolantFactoryMethodGLTFCubicSpline
  const values = track.values
  for (let i = 0; i < values.length; i++) {
    const component = i % size
    const tangent = cubic && (component < size / 3 || component >= 2 * size / 3)
    if (values[i] !== (tangent ? 0 : values[component])) return true
  }
  return false
}

/** Use the authored materials before any display fixes. Moving ancestors
 * exclude their entire subtree, so a rotating gimbal cannot leave a wall. */
export function walkParts(root: THREE.Object3D, clips: readonly THREE.AnimationClip[], imported = false) {
  const moving = new Set<string>()
  for (const clip of clips) for (const track of clip.tracks) {
    try {
      const binding = THREE.PropertyBinding.parseTrackName(track.name)
      if (['position', 'rotation', 'quaternion', 'scale'].includes(binding.propertyName) && changes(track)) {
        moving.add(binding.nodeName || root.name)
      }
    }
    catch { /* not a node track */ }
  }
  const parts: WalkPart[] = []
  // Bound both the worker input (including full backing buffers cloned by
  // postMessage) and expanded geometry. Repeated mesh instances count each
  // time. An over-budget model uses its old box, never a partial tree.
  const buffers = new Set<ArrayBufferLike>()
  let bytes = 0, vertices = 0, indices = 0, oversized = false
  function account(array?: THREE.TypedArray) {
    if (!array || buffers.has(array.buffer)) return
    buffers.add(array.buffer)
    bytes += array.buffer.byteLength
  }
  function visit(o: THREE.Object3D, parent: THREE.Matrix4, force: boolean) {
    if (oversized || !o.visible || moving.has(o.name) || moving.has(o.uuid) ||
        /^nosolid/i.test(o.name) || (!imported && (o.userData.notSolid || o.userData.oasisSelectionProxy))) return
    if (/^solid_/i.test(o.name)) force = true
    if (o.matrixAutoUpdate) o.updateMatrix()
    const matrix = o === root ? parent : new THREE.Matrix4().multiplyMatrices(parent, o.matrix)
    // A Z-up export can mirror its *local* Y without turning anything
    // upside down. Test what this reflection does to the file's up vector.
    if (o.matrix.determinant() < 0) {
      const up = new THREE.Vector3(0, 1, 0).transformDirection(parent.clone().invert())
      if (up.transformDirection(matrix).y < -1e-6) return
    }
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh &&
        !mesh.geometry.morphAttributes.position?.length) {
      const g = mesh.geometry
      const p = g.getAttribute('position')
      if (p && p.itemSize === 3) {
        const interleaved = 'isInterleavedBufferAttribute' in p
        const range = g.drawRange, available = g.index?.count ?? p.count
        const add = (material: THREE.Material, first: number, length: number) => {
          if (!material?.visible || (!force && !opaque(material))) return
          const start = Math.max(first, range.start, 0)
          const end = Math.min(available, first + length, range.start + range.count)
          if (oversized || end < start + 3) return
          account(p.array)
          account(g.index?.array)
          vertices += p.count
          indices += end - start
          if (parts.length >= 4096 || vertices > 5_000_000 || indices > 7_500_000 || bytes > 160 * 1024 ** 2) {
            oversized = true
            return
          }
          parts.push({ position: p.array, walkOnly: force && !opaque(material),
            stride: interleaved ? p.data.stride : 3, offset: interleaved ? p.offset : 0,
            normalized: p.normalized, doubleSided: material.side === THREE.DoubleSide, index: g.index?.array, start, count: 3 * Math.floor((end - start) / 3), matrix: matrix.toArray() })
        }
        if (Array.isArray(mesh.material)) {
          for (const group of g.groups) add(mesh.material[group.materialIndex ?? 0], group.start, group.count)
        } else add(mesh.material, 0, available)
      }
    }
    for (const child of o.children) visit(child, matrix, force)
  }
  visit(root, new THREE.Matrix4(), false)
  return oversized ? null : parts
}

// Source -> shared tree, instance -> same tree with its own world transform.
// No global list of loaded geometry. An unmounted file can be collected.
interface Entry { parts?: WalkPart[]; tree?: MeshBVH; pending?: boolean; failed?: boolean }
const sources = new WeakMap<THREE.Object3D, Entry>()
const instances = new WeakMap<THREE.Object3D, Entry>()
let revision = 0
export function walkRevision() { return revision }

export function registerWalkModel(instance: THREE.Object3D, source: THREE.Object3D, clips: readonly THREE.AnimationClip[], imported = false) {
  let entry = sources.get(source)
  if (!entry) {
    const parts = walkParts(source, clips, imported)
    entry = parts ? { parts } : { failed: true }
    sources.set(source, entry)
  }
  instances.set(instance, entry)
  revision++
}

let worker: Worker | undefined
const queue: Entry[] = []
function runNext() {
  const entry = queue[0]
  if (!entry) return
  const finish = (tree?: MeshBVH) => {
    entry.pending = false
    entry.failed = !tree
    entry.tree = tree
    revision++
    queue.shift()
    if (worker) worker.onmessage = worker.onerror = null
    runNext()
  }
  try {
    worker ??= new Worker(new URL('../../workers/walk-geometry.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => {
      worker?.terminate()
      worker = undefined
      finish()
    }
    worker.onmessage = ({ data }: MessageEvent<WalkTree | null>) => {
      let tree: MeshBVH | undefined
      try { if (data) tree = readWalkTree(data) } finally { finish(tree) }
    }
    // Structured clone keeps the render buffers attached. Only one file
    // may be in flight, including on a phone opening a whole village.
    worker.postMessage(entry.parts)
    entry.parts = undefined
  } catch {
    finish()
  }
}

/** Undefined means an unregistered/unsupported model. Only those need
 * the legacy box. A filtered or still loading model gets no phantom box. */
export function walkModel(group: THREE.Object3D) {
  let instance: THREE.Object3D | undefined
  group.traverse(o => { if (!instance && instances.has(o)) instance = o })
  if (!instance) return
  const entry = instances.get(instance)!
  if (entry.failed || typeof Worker === 'undefined') return
  if (entry.parts?.length && !entry.pending) {
    entry.pending = true
    queue.push(entry)
    if (queue.length === 1) runNext()
  }
  instance.updateWorldMatrix(true, false)
  return { instance, matrix: instance.matrixWorld, tree: entry.tree, pending: !!entry.pending }
}
