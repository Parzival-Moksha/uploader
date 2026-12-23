/**
 * Slice 3A: World GLB validation & referenced-only rebuild (Hacker Step 0 sign-off, 22 Dec:
 * C:/oasis-scratch/hacker/slice3-step0-signoff.md & C:/oasis-scratch/onlin0r/slice-3-world-glb-spec.md).
 *
 * Separate from COLLAB_AVATAR_LIMITS (collab-glb.ts stays completely untouched for 4B avatars).
 * Pure (zero Node or browser-only imports), so both the server validation worker and the browser share
 * the exact same checks and rebuilder.
 */
import { declaredImageSize, jpegSegments, jsonDepth } from './collab-glb.js'

export const WORLD_GLB_ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set([
  'KHR_materials_unlit',
  'KHR_materials_emissive_strength',
  'KHR_mesh_quantization',
])

export const COLLAB_WORLD_GLB_LIMITS = Object.freeze({
  maxFileBytes: 24 * 1024 * 1024,
  maxJsonChunkBytes: 2 * 1024 * 1024,
  maxJsonDepth: 64,
  maxTriangles: 600_000,
  maxExpandedTriangles: 1_500_000,
  maxVertices: 1_000_000,
  maxAccessorCount: 4_000_000,
  maxDecodedAccessorBytes: 64 * 1024 * 1024,
  maxAccessors: 4_096,
  maxBufferViews: 4_096,
  maxPrimitives: 256,
  maxPrimitiveInstances: 512,
  maxNodes: 2_000,
  maxNodeDepth: 64,
  maxMeshes: 256,
  maxMaterials: 64,
  maxImages: 32,
  maxTextures: 256,
  maxSamplers: 256,
  maxImageSide: 2_048,
  /** Pre-strip sum of raw RGBA8 source pixels across every embedded image (including unused images). */
  maxSourceImageBytes: 160 * 1024 * 1024,
  /** Sum of exact per-level mip chains across every GPU texture copy (sampler + colour/data). */
  maxImagePixelBytes: 160 * 1024 * 1024,
  maxSkins: 0,
  maxMorphTargets: 8,
  maxMorphTextureBytes: 16 * 1024 * 1024,
})

export type WorldGlbLimits = Readonly<Record<keyof typeof COLLAB_WORLD_GLB_LIMITS, number>>

export interface WorldGlbStats {
  bytes: number
  triangles: number
  expandedTriangles: number
  vertices: number
  decodedGeometryBytes: number
  sourceImageBytes: number
  gpuTextureBytes: number
  morphTextureBytes: number
  primitiveInstances: number
  expandedNodes: number
  images: number
  maxImageSide: number
}

export type WorldGlbCheck =
  | { ok: true; stats: WorldGlbStats }
  | { ok: false; step: number; why: string }

export type WorldGlbRebuild =
  | { ok: true; bytes: Uint8Array; stats: WorldGlbStats }
  | { ok: false; step: number; why: string }

const GLB_MAGIC = 0x46546c67 // 'glTF'
const CHUNK_JSON = 0x4e4f534a
const CHUNK_BIN = 0x004e4942
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_MAGIC = [0xff, 0xd8, 0xff]

const ACCESSOR_TYPE_SIZE: Record<string, number> = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16,
}
const COMPONENT_BYTES: Record<number, number> = {
  5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4,
}
const INDEX_COMPONENT_BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4 }

const COLOUR_SLOTS = new Set([
  'baseColorTexture', 'emissiveTexture', 'sheenColorTexture', 'specularColorTexture',
])

const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const list = (v: unknown): unknown[] | null => (v === undefined ? [] : Array.isArray(v) ? v : null)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function fail(step: number, why: string): WorldGlbCheck { return { ok: false, step, why } }

export function worldExtensionAllowed(name: unknown): boolean {
  return typeof name === 'string' && WORLD_GLB_ALLOWED_EXTENSIONS.has(name)
}

/**
 * Exact per-level RGBA8 mip chain byte sum (Hacker Step 0 sign-off Binding 2):
 * halves width and height independently, floored at 1, through 1x1.
 * Example: 2048x1 RGBA8 => 16,380 bytes.
 */
export function exactMipChainRgbaBytes(w: number, h: number): number {
  let sum = 0
  let cw = Math.max(1, Math.floor(w))
  let ch = Math.max(1, Math.floor(h))
  for (;;) {
    sum += cw * ch * 4
    if (cw === 1 && ch === 1) break
    cw = Math.max(1, Math.floor(cw / 2))
    ch = Math.max(1, Math.floor(ch / 2))
  }
  return sum
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB'])

/** Packed float32 morph texture bytes including row padding — worst-case across [4096, 8192, 16384] GPU widths. */
export function packedMorphTextureBytes(vertexCount: number, targetCount: number, hasNormals: boolean, hasColours: boolean): number {
  if (targetCount <= 0 || vertexCount <= 0) return 0
  const stride = hasColours ? 3 : hasNormals ? 2 : 1
  const texelsPerTarget = vertexCount * stride
  let worst = 0
  for (const maxWidth of [4096, 8192, 16384]) {
    const texWidth = Math.min(maxWidth, texelsPerTarget)
    const texHeight = Math.ceil(texelsPerTarget / texWidth)
    const bytes = texWidth * texHeight * targetCount * 16
    if (bytes > worst) worst = bytes
  }
  return worst
}

/** Zero-allocation PNG chunk strip planner: returns kept byte ranges within `b` and exact stripped byte length. */
function planPngStrip(b: Uint8Array): { slices: Array<[number, number]>; totalLength: number } | null {
  if (!startsWith(b, 0, PNG_MAGIC)) return null
  const slices: Array<[number, number]> = [[0, 8]]
  let totalLength = 8
  let i = 8
  while (i + 12 <= b.length) {
    const length = b[i] * 0x1000000 + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]
    if (length > b.length - i - 12) return null
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7])
    if (!/^[A-Za-z]{4}$/.test(type) || (i === 8 && type !== 'IHDR')) return null
    const end = i + 12 + length
    if (PNG_KEEP.has(type)) {
      slices.push([i, end])
      totalLength += end - i
    }
    if (type === 'IEND') return { slices, totalLength }
    i = end
  }
  return null
}

/** Zero-allocation JPEG segment strip planner: drops APP1-APP15 (EXIF/XMP/ICC) and COM, nothing after EOI. */
function planJpegStrip(b: Uint8Array): { slices: Array<[number, number]>; totalLength: number } | null {
  const segments = jpegSegments(b)
  if (!segments) return null
  const slices: Array<[number, number]> = []
  let totalLength = 0
  for (const s of segments) {
    if ((s.marker >= 0xe1 && s.marker <= 0xef) || s.marker === 0xfe) continue
    slices.push([s.start, s.end])
    totalLength += s.end - s.start
  }
  return { slices, totalLength }
}

function startsWith(bytes: Uint8Array, at: number, magic: number[]): boolean {
  if (at + magic.length > bytes.length) return false
  for (let i = 0; i < magic.length; i++) if (bytes[at + i] !== magic[i]) return false
  return true
}

/** Reject any `uri` key or disallowed extension anywhere in the glTF JSON tree. */
function checkJsonTree(value: unknown, depth = 0): string | null {
  if (depth > 80) return 'JSON tree too deep'
  if (Array.isArray(value)) {
    for (const item of value) {
      const err = checkJsonTree(item, depth + 1)
      if (err) return err
    }
    return null
  }
  if (isObject(value)) {
    for (const [key, inner] of Object.entries(value)) {
      if (key === 'uri') return 'a uri in the JSON'
      if (key === 'extensions') {
        if (!isObject(inner)) return 'extensions is not an object'
        for (const extName of Object.keys(inner)) {
          if (!worldExtensionAllowed(extName)) return `extension not allowed: ${extName.slice(0, 40)}`
        }
      }
      const err = checkJsonTree(inner, depth + 1)
      if (err) return err
    }
  }
  return null
}

function checkFiniteVector(value: unknown, length: number): boolean {
  return Array.isArray(value) && value.length === length && value.every(isFiniteNum)
}

interface ParsedAccessorMeta {
  index: number
  bufferView: number
  byteOffset: number
  byteStride: number
  componentType: number
  componentBytes: number
  itemSize: number
  elementBytes: number
  count: number
  normalized: boolean
  type: string
  min?: number[]
  max?: number[]
}

/** Read and check every index in a primitive's index accessor against vertexCount, without allocating. */
function checkIndicesInRange(
  bytes: Uint8Array,
  binStart: number,
  bufferViews: Record<string, unknown>[],
  acc: ParsedAccessorMeta,
  vertexCount: number,
): boolean {
  const bv = bufferViews[acc.bufferView]
  const bvOff = (bv.byteOffset as number | undefined) || 0
  const base = binStart + bvOff + acc.byteOffset
  const stride = acc.byteStride
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (acc.componentType === 5121) {
    for (let i = 0; i < acc.count; i++) {
      if (bytes[base + i * stride] >= vertexCount) return false
    }
    return true
  }
  if (acc.componentType === 5123) {
    for (let i = 0; i < acc.count; i++) {
      if (view.getUint16(base + i * stride, true) >= vertexCount) return false
    }
    return true
  }
  if (acc.componentType === 5125) {
    for (let i = 0; i < acc.count; i++) {
      if (view.getUint32(base + i * stride, true) >= vertexCount) return false
    }
    return true
  }
  return false
}

/** Verify all float32 components in an accessor (e.g. POSITION / morph POSITION) are finite. */
function checkFloatAccessorFinite(
  bytes: Uint8Array,
  binStart: number,
  bufferViews: Record<string, unknown>[],
  acc: ParsedAccessorMeta,
): boolean {
  if (acc.componentType !== 5126) return true
  const bv = bufferViews[acc.bufferView]
  const bvOff = (bv.byteOffset as number | undefined) || 0
  const base = binStart + bvOff + acc.byteOffset
  const stride = acc.byteStride
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < acc.count; i++) {
    const elemStart = base + i * stride
    for (let c = 0; c < acc.itemSize; c++) {
      if (!Number.isFinite(view.getFloat32(elemStart + c * 4, true))) return false
    }
  }
  return true
}

function textureUses(materials: Record<string, unknown>[]): { colour: Set<number>; data: Set<number> } | null {
  const uses = { colour: new Set<number>(), data: new Set<number>() }
  let bad = false
  const mark = (slot: string, index: unknown) => {
    if (isIndex(index)) (COLOUR_SLOTS.has(slot) ? uses.colour : uses.data).add(index)
    else bad = true
  }
  const walk = (value: Record<string, unknown>) => {
    for (const [key, inner] of Object.entries(value)) {
      if (!isObject(inner)) continue
      if ('index' in inner) mark(key, inner.index)
      walk(inner)
    }
  }
  for (const material of materials) walk(material)
  return bad ? null : uses
}

/**
 * Validate a World GLB against COLLAB_WORLD_GLB_LIMITS and all Hacker Step 0 sign-off bindings.
 * When `forbidAnimations` is true (default on rebuilt output and guest validation), any `animations`
 * key is rejected; during raw owner input pre-strip, `forbidAnimations: false` lets rebuild strip them.
 */
export function validateWorldGlb(
  bytes: Uint8Array,
  limits: WorldGlbLimits = COLLAB_WORLD_GLB_LIMITS,
  options: { forbidAnimations?: boolean } = {},
): WorldGlbCheck {
  const forbidAnimations = options.forbidAnimations ?? true
  if (bytes.length > limits.maxFileBytes) return fail(1, `file over ${limits.maxFileBytes / 1048576} MiB`)
  if (bytes.length < 12) return fail(1, 'shorter than a GLB header')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== GLB_MAGIC) return fail(1, 'not a GLB (magic)')
  if (view.getUint32(4, true) !== 2) return fail(1, 'not GLB version 2')
  if (view.getUint32(8, true) !== bytes.length) return fail(1, 'header length mismatch')

  if (bytes.length < 20) return fail(2, 'no JSON chunk')
  const jsonLength = view.getUint32(12, true)
  if (view.getUint32(16, true) !== CHUNK_JSON) return fail(2, 'chunk 0 is not JSON')
  if (jsonLength > limits.maxJsonChunkBytes) return fail(2, `JSON chunk over ${limits.maxJsonChunkBytes / 1048576} MiB`)
  const binHeader = 20 + jsonLength
  if (binHeader + 8 > bytes.length) return fail(2, 'no BIN chunk')
  const binLength = view.getUint32(binHeader, true)
  if (view.getUint32(binHeader + 4, true) !== CHUNK_BIN) return fail(2, 'chunk 1 is not BIN')
  const binStart = binHeader + 8
  if (binStart + binLength !== bytes.length) return fail(2, 'trailing bytes or truncated BIN chunk')

  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, binHeader)) } catch { return fail(3, 'JSON chunk is not valid UTF-8') }
  if (jsonDepth(text) > limits.maxJsonDepth) return fail(3, `JSON depth exceeds ${limits.maxJsonDepth}`)
  let gltf: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isObject(parsed)) return fail(3, 'JSON is not an object')
    gltf = parsed
  } catch { return fail(3, 'JSON does not parse') }

  // 3. Buffers: exactly one embedded BIN buffer, zero URIs, strict extension check across entire tree.
  const buffers = list(gltf.buffers)
  if (!buffers || buffers.length !== 1 || !isObject(buffers[0])) return fail(3, 'not exactly one buffer')
  if ('uri' in buffers[0]) return fail(3, 'buffer has a uri')
  if (!isIndex(buffers[0].byteLength) || buffers[0].byteLength > binLength) return fail(3, 'buffer byteLength past BIN chunk')

  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    const names = list(gltf[key])
    if (!names) return fail(6, `${key} is not a list`)
    for (const name of names) {
      if (!worldExtensionAllowed(name)) return fail(6, `extension not allowed: ${typeof name === 'string' ? name.slice(0, 40) : typeof name}`)
    }
  }
  const treeErr = checkJsonTree(gltf)
  if (treeErr) return fail(treeErr.startsWith('extension') ? 6 : 4, treeErr)

  if (forbidAnimations && gltf.animations !== undefined) {
    const anims = list(gltf.animations)
    if (!anims || anims.length > 0) return fail(7, 'animations are not allowed in world GLB output')
  }

  // 4. Table length ceilings.
  const counted: Array<[string, number]> = [
    ['bufferViews', limits.maxBufferViews],
    ['accessors', limits.maxAccessors],
    ['nodes', limits.maxNodes],
    ['meshes', limits.maxMeshes],
    ['materials', limits.maxMaterials],
    ['images', limits.maxImages],
    ['textures', limits.maxTextures],
    ['samplers', limits.maxSamplers],
    ['skins', limits.maxSkins],
  ]
  for (const [key, max] of counted) {
    const items = list(gltf[key])
    if (!items) return fail(7, `${key} is not a list`)
    if (items.length > max) return fail(7, `${key}: ${items.length} over ${max}`)
  }

  // 5. BufferViews inside BIN chunk.
  const rawBufferViews = list(gltf.bufferViews)!
  const bufferViews: Record<string, unknown>[] = []
  for (const bv of rawBufferViews) {
    if (!isObject(bv)) return fail(5, 'bufferView is not an object')
    const offset = bv.byteOffset === undefined ? 0 : bv.byteOffset
    if (bv.buffer !== 0 || !isIndex(offset) || !isIndex(bv.byteLength)) return fail(5, 'bufferView bad buffer/offset/length')
    if (offset + bv.byteLength > binLength) return fail(5, 'bufferView past end of BIN chunk')
    if (bv.byteStride !== undefined && (!isIndex(bv.byteStride) || bv.byteStride < 4 || bv.byteStride > 252 || bv.byteStride % 4 !== 0)) {
      return fail(5, 'bufferView bad byteStride')
    }
    bufferViews.push(bv)
  }

  // 6. Images: magic bytes, declared header size <= maxImageSide, pre-strip source pixel cap, exact mip sums.
  const rawImages = list(gltf.images)!
  let sourceImageBytes = 0
  let maxImageSide = 0
  const imageMipBytes: number[] = []
  for (const image of rawImages) {
    if (!isObject(image)) return fail(4, 'image is not an object')
    if (!isIndex(image.bufferView) || image.bufferView >= bufferViews.length) return fail(4, 'image missing valid bufferView')
    const bv = bufferViews[image.bufferView]
    const at = binStart + ((bv.byteOffset as number | undefined) || 0)
    const len = bv.byteLength as number
    let isPng = false
    if (image.mimeType === 'image/png') {
      if (!startsWith(bytes, at, PNG_MAGIC) || len < 8) return fail(4, 'image/png magic mismatch')
      isPng = true
    } else if (image.mimeType === 'image/jpeg') {
      if (!startsWith(bytes, at, JPEG_MAGIC) || len < 3) return fail(4, 'image/jpeg magic mismatch')
    } else {
      return fail(4, 'image must be image/png or image/jpeg')
    }
    const size = declaredImageSize(bytes.subarray(at, at + len), isPng)
    if (!size) return fail(4, 'cannot read image dimensions from header')
    if (size.w > limits.maxImageSide || size.h > limits.maxImageSide) {
      return fail(4, `image over ${limits.maxImageSide}px a side`)
    }
    maxImageSide = Math.max(maxImageSide, size.w, size.h)
    sourceImageBytes += size.w * size.h * 4
    if (sourceImageBytes > limits.maxSourceImageBytes) {
      return fail(4, `source images decode over ${limits.maxSourceImageBytes / 1048576} MiB`)
    }
    imageMipBytes.push(exactMipChainRgbaBytes(size.w, size.h))
  }

  // Materials & exact per-level mip chain GPU texture copies.
  const rawMaterials = list(gltf.materials)!
  const materials: Record<string, unknown>[] = []
  for (const m of rawMaterials) {
    if (!isObject(m)) return fail(7, 'material is not an object')
    materials.push(m)
  }
  const uses = textureUses(materials)
  if (!uses) return fail(7, 'material texture index is not a whole number')
  const rawSamplers = list(gltf.samplers)!
  const rawTextures = list(gltf.textures)!
  for (const tIdx of uses.colour) {
    if (tIdx >= rawTextures.length) return fail(7, 'material texture index out of range')
  }
  for (const tIdx of uses.data) {
    if (tIdx >= rawTextures.length) return fail(7, 'material texture index out of range')
  }
  const texCopies = new Set<string>()
  let gpuTextureBytes = 0
  for (const [tIdx, tex] of rawTextures.entries()) {
    if (!isObject(tex)) return fail(7, 'texture is not an object')
    if (!isIndex(tex.source) || tex.source >= imageMipBytes.length) return fail(7, 'texture without valid source')
    const sampler = tex.sampler === undefined ? {} : isIndex(tex.sampler) ? rawSamplers[tex.sampler] : undefined
    if (!isObject(sampler)) return fail(7, 'texture with bad sampler')
    const { wrapS = 10497, wrapT = 10497, magFilter = 9729, minFilter = 9987 } = sampler
    const settings = [wrapS, wrapT, magFilter, minFilter]
    if (!settings.every(isIndex)) return fail(7, 'sampler with bad setting')
    const isData = uses.data.has(tIdx)
    const isColour = uses.colour.has(tIdx) || !isData
    for (const use of [isColour && 'colour', isData && 'data']) {
      if (!use) continue
      const key = [tex.source, ...settings, use].join()
      if (texCopies.has(key)) continue
      texCopies.add(key)
      gpuTextureBytes += imageMipBytes[tex.source]
      if (gpuTextureBytes > limits.maxImagePixelBytes) {
        return fail(7, `textures with mips exceed ${limits.maxImagePixelBytes / 1048576} MiB`)
      }
    }
  }

  // 7. Accessors: zero sparse accessors, strict bounds, decoded geometry budget.
  const rawAccessors = list(gltf.accessors)!
  const accessors: ParsedAccessorMeta[] = []
  let decodedGeometryBytes = 0
  for (const [idx, acc] of rawAccessors.entries()) {
    if (!isObject(acc)) return fail(7, 'accessor is not an object')
    if (acc.sparse !== undefined) return fail(7, 'sparse accessors are not allowed in world GLBs')
    const itemSize = typeof acc.type === 'string' ? ACCESSOR_TYPE_SIZE[acc.type] : undefined
    const componentBytes = isIndex(acc.componentType) ? COMPONENT_BYTES[acc.componentType] : undefined
    if (!itemSize || !componentBytes) return fail(7, 'accessor bad type or componentType')
    const count = acc.count
    if (!isIndex(count) || count < 1 || count > limits.maxAccessorCount) {
      return fail(7, `accessor count outside 1..${limits.maxAccessorCount}`)
    }
    const elementBytes = itemSize * componentBytes
    const byteOffset = acc.byteOffset === undefined ? 0 : acc.byteOffset
    if (!isIndex(byteOffset) || byteOffset % componentBytes !== 0) return fail(7, 'accessor bad byteOffset')
    if (!isIndex(acc.bufferView) || acc.bufferView >= bufferViews.length) return fail(7, 'accessor missing valid bufferView')
    const bv = bufferViews[acc.bufferView]
    const bvOffset = (bv.byteOffset as number | undefined) || 0
    if ((bvOffset + byteOffset) % componentBytes !== 0) return fail(7, 'accessor unaligned in BIN chunk')
    const stride = bv.byteStride === undefined ? elementBytes : (bv.byteStride as number)
    if (stride < elementBytes || stride > 252) return fail(7, 'accessor stride smaller than element')
    if (byteOffset + (count - 1) * stride + elementBytes > (bv.byteLength as number)) {
      return fail(7, 'accessor past end of bufferView')
    }
    if (acc.min !== undefined && !checkFiniteVector(acc.min, itemSize)) return fail(7, 'accessor bad min')
    if (acc.max !== undefined && !checkFiniteVector(acc.max, itemSize)) return fail(7, 'accessor bad max')
    decodedGeometryBytes += count * elementBytes
    if (decodedGeometryBytes > limits.maxDecodedAccessorBytes) {
      return fail(7, `decoded accessors exceed ${limits.maxDecodedAccessorBytes / 1048576} MiB`)
    }
    accessors.push({
      index: idx,
      bufferView: acc.bufferView,
      byteOffset,
      byteStride: stride,
      componentType: acc.componentType as number,
      componentBytes,
      itemSize,
      elementBytes,
      count,
      normalized: acc.normalized === true,
      type: acc.type as string,
      min: acc.min as number[] | undefined,
      max: acc.max as number[] | undefined,
    })
  }

  // 8. Meshes & primitives: triangle lists only, index bounds, same-sized attributes & morph targets, finite positions.
  const rawMeshes = list(gltf.meshes)!
  let totalPrimitives = 0
  let vertices = 0
  let triangles = 0
  let morphTextureBytes = 0
  const meshTris: number[] = []
  const meshPrimCount: number[] = []
  const meshMorphCount: number[] = []
  const checkedFiniteAccessors = new Set<number>()
  const ensureFinite = (acc: ParsedAccessorMeta): boolean => {
    if (checkedFiniteAccessors.has(acc.index)) return true
    if (!checkFloatAccessorFinite(bytes, binStart, bufferViews, acc)) return false
    checkedFiniteAccessors.add(acc.index)
    return true
  }

  for (const mesh of rawMeshes) {
    if (!isObject(mesh)) return fail(7, 'mesh is not an object')
    const primitives = list(mesh.primitives)
    if (!primitives || primitives.length === 0) return fail(7, 'mesh without primitives')
    let mTris = 0
    let mMorphs: number | null = null
    for (const primitive of primitives) {
      totalPrimitives += 1
      if (totalPrimitives > limits.maxPrimitives) return fail(7, `primitives over ${limits.maxPrimitives}`)
      if (!isObject(primitive) || !isObject(primitive.attributes)) return fail(7, 'primitive without attributes')
      const mode = primitive.mode === undefined ? 4 : primitive.mode
      if (mode !== 4) return fail(7, 'only triangle list primitives (mode 4) are allowed')
      const posIdx = primitive.attributes.POSITION
      if (!isIndex(posIdx) || posIdx >= accessors.length) return fail(7, 'primitive without valid POSITION')
      const posAcc = accessors[posIdx]
      if (posAcc.type !== 'VEC3') return fail(7, 'POSITION must be VEC3')
      if (!ensureFinite(posAcc)) return fail(7, 'POSITION contains non-finite float')
      const posCount = posAcc.count
      for (const [attrName, attrIdx] of Object.entries(primitive.attributes)) {
        if (!isIndex(attrIdx) || attrIdx >= accessors.length) return fail(7, `bad attribute ${attrName}`)
        const attrAcc = accessors[attrIdx]
        if (attrAcc.count !== posCount) return fail(7, `attribute ${attrName} count mismatch`)
        if (attrName === 'NORMAL' || attrName === 'TANGENT') {
          if (!ensureFinite(attrAcc)) return fail(7, `${attrName} contains non-finite float`)
        }
      }
      if (primitive.material !== undefined && (!isIndex(primitive.material) || primitive.material >= materials.length)) {
        return fail(7, 'primitive references invalid material')
      }

      // Morph targets: <= 8, same-sized attributes, finite floats, exact padded float morph texture sum <= 16 MiB.
      const targets = list(primitive.targets)
      if (!targets) return fail(7, 'primitive targets is not a list')
      if (targets.length > limits.maxMorphTargets) return fail(7, `morph targets over ${limits.maxMorphTargets}`)
      if (mMorphs === null) mMorphs = targets.length
      else if (mMorphs !== targets.length) return fail(7, 'inconsistent morph target count across primitives of a mesh')
      for (const target of targets) {
        if (!isObject(target)) return fail(7, 'morph target is not an object')
        for (const [tAttr, tIdx] of Object.entries(target)) {
          if (!isIndex(tIdx) || tIdx >= accessors.length) return fail(7, `morph target bad accessor ${tAttr}`)
          const tAcc = accessors[tIdx]
          if (tAcc.count !== posCount) return fail(7, `morph target ${tAttr} count mismatch`)
          if (!ensureFinite(tAcc)) return fail(7, `morph target ${tAttr} has non-finite float`)
        }
      }
      if (targets.length > 0) {
        const hasNormals = targets.some(t => isObject(t) && 'NORMAL' in t)
        const hasColours = targets.some(t => isObject(t) && 'COLOR_0' in t)
        morphTextureBytes += packedMorphTextureBytes(posCount, targets.length, hasNormals, hasColours)
        if (morphTextureBytes > limits.maxMorphTextureBytes) {
          return fail(7, `morph textures exceed ${limits.maxMorphTextureBytes / 1048576} MiB`)
        }
      }

      let drawn = posCount
      if (primitive.indices !== undefined) {
        if (!isIndex(primitive.indices) || primitive.indices >= accessors.length) return fail(7, 'primitive bad indices accessor')
        const idxAcc = accessors[primitive.indices]
        if (idxAcc.type !== 'SCALAR' || !INDEX_COMPONENT_BYTES[idxAcc.componentType]) {
          return fail(7, 'primitive indices must be SCALAR unsigned int')
        }
        if (bufferViews[idxAcc.bufferView].byteStride !== undefined) {
          return fail(7, 'primitive indices bufferView must not define byteStride')
        }
        if (!checkIndicesInRange(bytes, binStart, bufferViews, idxAcc, posCount)) {
          return fail(7, 'primitive index out of vertex bounds')
        }
        drawn = idxAcc.count
      }
      const pTris = Math.floor(drawn / 3)
      vertices += posCount
      triangles += pTris
      mTris += pTris
      if (vertices > limits.maxVertices) return fail(7, `vertices over ${limits.maxVertices}`)
      if (triangles > limits.maxTriangles) return fail(7, `triangles over ${limits.maxTriangles}`)
    }
    if (mesh.weights !== undefined) {
      if (!Array.isArray(mesh.weights) || !mesh.weights.every(isFiniteNum) || mesh.weights.length !== (mMorphs || 0)) {
        return fail(7, 'mesh weights invalid or mismatched with morph targets')
      }
    }
    meshTris.push(mTris)
    meshPrimCount.push(primitives.length)
    meshMorphCount.push(mMorphs || 0)
  }

  // 9. Single scene & strict disjoint single-parent forest (Hacker Step 0 sign-off Binding 1).
  const scenes = list(gltf.scenes)
  if (!scenes || scenes.length !== 1 || !isObject(scenes[0])) return fail(7, 'world GLB must contain exactly one scene')
  if (gltf.scene !== undefined && gltf.scene !== 0) return fail(7, 'default scene must be 0')
  const sceneRoots = list(scenes[0].nodes)
  if (!sceneRoots) return fail(7, 'scene.nodes is not a list')

  const rawNodes = list(gltf.nodes)!
  const nodes: Record<string, unknown>[] = []
  for (const n of rawNodes) {
    if (!isObject(n)) return fail(7, 'node is not an object')
    if (n.skin !== undefined) return fail(7, 'skinned nodes are not allowed')
    if (n.matrix !== undefined) {
      if (!checkFiniteVector(n.matrix, 16)) return fail(7, 'node has invalid matrix')
      if (n.translation !== undefined || n.rotation !== undefined || n.scale !== undefined) {
        return fail(7, 'node cannot mix matrix and TRS')
      }
    }
    if (n.translation !== undefined && !checkFiniteVector(n.translation, 3)) return fail(7, 'node has invalid translation')
    if (n.rotation !== undefined && !checkFiniteVector(n.rotation, 4)) return fail(7, 'node has invalid rotation')
    if (n.scale !== undefined && !checkFiniteVector(n.scale, 3)) return fail(7, 'node has invalid scale')
    if (n.mesh !== undefined && (!isIndex(n.mesh) || n.mesh >= meshTris.length)) return fail(7, 'node references invalid mesh')
    if (n.weights !== undefined) {
      const expected = isIndex(n.mesh) ? meshMorphCount[n.mesh] : 0
      if (!Array.isArray(n.weights) || !n.weights.every(isFiniteNum) || n.weights.length !== expected) {
        return fail(7, 'node weights invalid or mismatched with mesh morph targets')
      }
    }
    nodes.push(n)
  }

  // Disjoint single-parent check across ALL nodes in the file (roots cannot have parents; no shared children; no cycles).
  const parentOf = new Int32Array(nodes.length).fill(-1)
  for (let i = 0; i < nodes.length; i++) {
    const children = list(nodes[i].children)
    if (!children) return fail(7, 'node.children is not a list')
    for (const c of children) {
      if (!isIndex(c) || c >= nodes.length) return fail(7, 'node child index out of range')
      if (c === i) return fail(7, 'node cannot be its own child')
      if (parentOf[c] !== -1) return fail(7, 'node has multiple parents (not a disjoint forest)')
      parentOf[c] = i
    }
  }
  // Check for cycles across the entire node table (even disconnected cycles).
  const color = new Uint8Array(nodes.length) // 0=unvisited, 1=visiting, 2=done
  for (let start = 0; start < nodes.length; start++) {
    if (color[start] !== 0) continue
    const stack: Array<[number, number]> = [[start, 0]]
    while (stack.length) {
      const top = stack[stack.length - 1]
      const idx = top[0]
      const depth = top[1]
      if (depth > limits.maxNodeDepth) return fail(7, `node tree depth exceeds ${limits.maxNodeDepth}`)
      if (color[idx] === 0) {
        color[idx] = 1
        const children = list(nodes[idx].children) as number[]
        for (const c of children) {
          if (color[c] === 1) return fail(7, 'cycle in node hierarchy')
          if (color[c] === 0) stack.push([c, depth + 1])
        }
      } else {
        color[idx] = 2
        stack.pop()
      }
    }
  }

  // Walk reachable nodes from scenes[0].nodes (roots must be unique and have no parent).
  const seenRoots = new Set<number>()
  let expandedNodes = 0
  let expandedTriangles = 0
  let primitiveInstances = 0
  const walkStack: Array<[number, number]> = []
  for (const r of sceneRoots) {
    if (!isIndex(r) || r >= nodes.length) return fail(7, 'scene root index out of range')
    if (seenRoots.has(r)) return fail(7, 'duplicate scene root node')
    if (parentOf[r] !== -1) return fail(7, 'scene root node also has a parent')
    seenRoots.add(r)
    walkStack.push([r, 0])
  }
  while (walkStack.length) {
    const [nIdx, depth] = walkStack.pop()!
    if (depth > limits.maxNodeDepth) return fail(7, `scene node depth exceeds ${limits.maxNodeDepth}`)
    expandedNodes += 1
    const node = nodes[nIdx]
    if (isIndex(node.mesh)) {
      expandedTriangles += meshTris[node.mesh]
      primitiveInstances += meshPrimCount[node.mesh]
      if (expandedTriangles > limits.maxExpandedTriangles) {
        return fail(7, `expanded triangles over ${limits.maxExpandedTriangles}`)
      }
      if (primitiveInstances > limits.maxPrimitiveInstances) {
        return fail(7, `primitive instances over ${limits.maxPrimitiveInstances}`)
      }
    }
    for (const c of (list(node.children) as number[])) walkStack.push([c, depth + 1])
  }

  return {
    ok: true,
    stats: {
      bytes: bytes.length,
      triangles,
      expandedTriangles,
      vertices,
      decodedGeometryBytes,
      sourceImageBytes,
      gpuTextureBytes,
      morphTextureBytes,
      primitiveInstances,
      expandedNodes,
      images: rawImages.length,
      maxImageSide,
    },
  }
}

/** Scrub extras, drop all source names, and keep only the 3 allowed extensions. */
function scrubWorldJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrubWorldJson)
  if (!isObject(value)) return value
  const out: Record<string, unknown> = Object.create(null)
  for (const [key, v] of Object.entries(value)) {
    if (key === 'extras' || key === 'name') continue
    if (key === 'extensions' && isObject(v)) {
      const kept: Record<string, unknown> = Object.create(null)
      for (const [ext, body] of Object.entries(v)) {
        if (worldExtensionAllowed(ext)) kept[ext] = scrubWorldJson(body)
      }
      if (Object.keys(kept).length > 0) out[key] = kept
      continue
    }
    out[key] = scrubWorldJson(v)
  }
  return out
}

/**
 * The only three words a rebuilt file may carry as a name. The Oasis reads from a part's name whether people stand on
 * it (src/lib/forge/walk-model.ts); without them the clouds under Upfall became a floor online (23 Dec). Nothing of the
 * file's own names travels, not even what follows a marker.
 */
export const WORLD_GLB_PART_NAMES = Object.freeze({
  /** Walked through: a nosolid name, a notSolid tag, or a part an animation moves (it stands still online). */
  through: 'nosolid',
  /** Stood on although its material is see-through. */
  solid: 'solid_',
  /** A part with a name of its own that says neither, so that its mesh's marker does not count (as in GLTFLoader). */
  plain: 'part',
})

/** A name as three's GLTFLoader leaves it, which is what the walk tests. */
function loadedName(name: unknown): string {
  return typeof name === 'string' ? name.replace(/\s/g, '_').replace(/[[\].:/]/g, '') : ''
}
function partMarker(name: unknown): string | undefined {
  const loaded = loadedName(name)
  if (/^nosolid/i.test(loaded)) return WORLD_GLB_PART_NAMES.through
  return /^solid_/i.test(loaded) ? WORLD_GLB_PART_NAMES.solid : undefined
}
function taggedThrough(extras: unknown): boolean {
  return isObject(extras) && Boolean(extras.notSolid || extras.oasisSelectionProxy)
}

const COMPONENT_READERS: Record<number, (v: DataView, at: number) => number> = {
  5120: (v, at) => v.getInt8(at), 5121: (v, at) => v.getUint8(at),
  5122: (v, at) => v.getInt16(at, true), 5123: (v, at) => v.getUint16(at, true),
  5125: (v, at) => v.getUint32(at, true), 5126: (v, at) => v.getFloat32(at, true),
}

/**
 * The nodes an animation really moves (a constant channel moves nothing), by the walk's own rule. The file has passed
 * validateWorldGlb, so every accessor lies inside BIN; each is read at most twice however many channels name it.
 */
function movedNodes(parsed: Record<string, unknown>, bin: Uint8Array): Set<number> {
  const moved = new Set<number>()
  const accessors = (parsed.accessors as Record<string, unknown>[]) || []
  const views = (parsed.bufferViews as Record<string, unknown>[]) || []
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  const known = new Map<string, boolean>()
  const varies = (output: number, cubic: boolean): boolean => {
    const key = `${output}:${cubic}`
    const before = known.get(key)
    if (before !== undefined) return before
    const acc = accessors[output]
    const componentType = acc.componentType as number
    const read = COMPONENT_READERS[componentType], bytes = COMPONENT_BYTES[componentType]!
    const items = ACCESSOR_TYPE_SIZE[acc.type as string]!, bv = views[acc.bufferView as number]
    const start = ((bv.byteOffset as number | undefined) || 0) + ((acc.byteOffset as number | undefined) || 0)
    const stride = (bv.byteStride as number | undefined) ?? items * bytes
    const value = (element: number, item: number) => read(data, start + element * stride + item * bytes)
    let found = false
    for (let e = 0; e < (acc.count as number) && !found; e++) {
      // A cubic key is three elements: tangent in, value, tangent out. A tangent moves the part between equal keys.
      const tangent = cubic && e % 3 !== 1
      for (let i = 0; i < items && !found; i++) found = value(e, i) !== (tangent ? 0 : value(cubic ? 1 : 0, i))
    }
    known.set(key, found)
    return found
  }
  for (const animation of list(parsed.animations) || []) {
    if (!isObject(animation)) continue
    const samplers = list(animation.samplers) || []
    for (const channel of list(animation.channels) || []) {
      if (!isObject(channel) || !isObject(channel.target) || !isIndex(channel.sampler)) continue
      const { node, path } = channel.target
      if (!isIndex(node) || moved.has(node) || (path !== 'translation' && path !== 'rotation' && path !== 'scale')) continue
      const sampler = samplers[channel.sampler]
      if (!isObject(sampler) || !isIndex(sampler.input) || !isIndex(sampler.output)) continue
      const input = accessors[sampler.input], output = accessors[sampler.output]
      if (!input || !output || (input.count as number) < 2) continue
      const cubic = sampler.interpolation === 'CUBICSPLINE'
      if (output.type !== (path === 'rotation' ? 'VEC4' : 'VEC3') || output.count !== (input.count as number) * (cubic ? 3 : 1)) continue
      if (varies(sampler.output, cubic)) moved.add(node)
    }
  }
  return moved
}

interface AccessorCopyPlan {
  dstOffset: number
  srcOffset: number
  srcStride: number
  dstStride: number
  elementBytes: number
  count: number
}

interface ImageCopyPlan {
  dstOffset: number
  srcBase: number
  slices: Array<[number, number]>
}

/**
 * Validate and rebuild a World GLB in two zero-concat passes copying ONLY reachable referenced objects
 * and ONLY referenced slices inside bufferViews (Hacker Step 0 sign-off Binding 4 & rd-e290 #3):
 * - Pass 1 computes exact stripped image sizes, exact packed accessor layout, exact JSON size, and exact
 *   total output bytes BEFORE allocating any repacked buffers or the output buffer, aborting immediately
 *   if totalBytes exceeds min(options.maxOutBytes, limits.maxFileBytes).
 * - Pass 2 allocates a single zero-filled output Uint8Array and writes accessor & image slices directly.
 * Drops animations, skins, cameras, extras, ALL source name fields, unreferenced tables, image metadata, and gaps.
 * A part keeps one of WORLD_GLB_PART_NAMES where its name, tag or movement said how people walk on it.
 */
export function rebuildWorldGlb(
  bytes: Uint8Array,
  limits: WorldGlbLimits = COLLAB_WORLD_GLB_LIMITS,
  options: { maxOutBytes?: number } = {},
): WorldGlbRebuild {
  const first = validateWorldGlb(bytes, limits, { forbidAnimations: false })
  if (!first.ok) return first

  const outCap = Math.min(limits.maxFileBytes, options.maxOutBytes ?? limits.maxFileBytes)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLength = view.getUint32(12, true)
  const bin = bytes.subarray(20 + jsonLength + 8)
  const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes.subarray(20, 20 + jsonLength))) as Record<string, unknown>

  const srcScenes = (parsed.scenes as Record<string, unknown>[]) || []
  const srcNodes = (parsed.nodes as Record<string, unknown>[]) || []
  const srcMeshes = (parsed.meshes as Record<string, unknown>[]) || []
  const srcMaterials = (parsed.materials as Record<string, unknown>[]) || []
  const srcTextures = (parsed.textures as Record<string, unknown>[]) || []
  const srcSamplers = (parsed.samplers as Record<string, unknown>[]) || []
  const srcImages = (parsed.images as Record<string, unknown>[]) || []
  const srcAccessors = (parsed.accessors as Record<string, unknown>[]) || []
  const srcBufferViews = (parsed.bufferViews as Record<string, unknown>[]) || []

  // 1. Collect reachable indices starting strictly from scenes[0].nodes.
  const reachNodes = new Set<number>()
  const reachMeshes = new Set<number>()
  const reachMaterials = new Set<number>()
  const reachTextures = new Set<number>()
  const reachSamplers = new Set<number>()
  const reachImages = new Set<number>()
  const reachAccessors = new Set<number>()
  const vertexAttrAccessors = new Set<number>()

  const nodeQueue = [...((srcScenes[0]?.nodes as number[]) || [])]
  while (nodeQueue.length) {
    const nIdx = nodeQueue.pop()!
    if (reachNodes.has(nIdx)) continue
    reachNodes.add(nIdx)
    const node = srcNodes[nIdx]
    if (isIndex(node.mesh)) reachMeshes.add(node.mesh)
    for (const c of ((node.children as number[]) || [])) nodeQueue.push(c)
  }
  for (const mIdx of reachMeshes) {
    const mesh = srcMeshes[mIdx]
    for (const prim of (mesh.primitives as Record<string, unknown>[])) {
      if (isIndex(prim.material)) reachMaterials.add(prim.material)
      if (isIndex(prim.indices)) reachAccessors.add(prim.indices)
      const attrs = prim.attributes as Record<string, number>
      for (const aIdx of Object.values(attrs)) {
        reachAccessors.add(aIdx)
        vertexAttrAccessors.add(aIdx)
      }
      for (const target of ((prim.targets as Record<string, number>[]) || [])) {
        for (const aIdx of Object.values(target)) {
          reachAccessors.add(aIdx)
          vertexAttrAccessors.add(aIdx)
        }
      }
    }
  }
  const collectTexFromMaterial = (obj: Record<string, unknown>) => {
    for (const inner of Object.values(obj)) {
      if (!isObject(inner)) continue
      if (isIndex(inner.index)) reachTextures.add(inner.index)
      collectTexFromMaterial(inner)
    }
  }
  for (const matIdx of reachMaterials) collectTexFromMaterial(srcMaterials[matIdx])
  for (const tIdx of reachTextures) {
    const tex = srcTextures[tIdx]
    if (isIndex(tex.source)) reachImages.add(tex.source)
    if (isIndex(tex.sampler)) reachSamplers.add(tex.sampler)
  }

  // Deterministic index remapping maps (oldIndex -> newIndex).
  const makeMap = (set: Set<number>) => {
    const sorted = [...set].sort((a, b) => a - b)
    const map = new Map<number, number>()
    sorted.forEach((oldIdx, newIdx) => map.set(oldIdx, newIdx))
    return { sorted, map }
  }
  const nodeMap = makeMap(reachNodes)
  const meshMap = makeMap(reachMeshes)
  const matMap = makeMap(reachMaterials)
  const texMap = makeMap(reachTextures)
  const sampMap = makeMap(reachSamplers)
  const imgMap = makeMap(reachImages)
  const accMap = makeMap(reachAccessors)

  // PASS 1 (size & copy-plan pass — ZERO ArrayBuffer copies allocated before totalBytes <= outCap is proven).
  const newBufferViews: Record<string, unknown>[] = []
  const accPlans: AccessorCopyPlan[] = []
  const imgPlans: ImageCopyPlan[] = []
  let binOffset = 0

  const planView = (byteLength: number, extra: Record<string, unknown> = {}): { bvIdx: number; dstOffset: number } | null => {
    const prePad = (4 - (binOffset % 4)) % 4
    binOffset += prePad
    const dstOffset = binOffset
    const paddedEnd = dstOffset + byteLength + ((4 - (byteLength % 4)) % 4)
    if (28 + paddedEnd > outCap) return null
    const bvIdx = newBufferViews.length
    newBufferViews.push({ buffer: 0, byteOffset: dstOffset, byteLength, ...extra })
    binOffset = paddedEnd
    return { bvIdx, dstOffset }
  }

  // 2. Plan ONLY referenced accessor slices (packing out shared-view gaps; zero-filled alignment padding).
  const newAccessors: Record<string, unknown>[] = []
  for (const oldAccIdx of accMap.sorted) {
    const acc = srcAccessors[oldAccIdx]
    const bv = srcBufferViews[acc.bufferView as number]
    const itemSize = ACCESSOR_TYPE_SIZE[acc.type as string]
    const componentBytes = COMPONENT_BYTES[acc.componentType as number]
    const elementBytes = itemSize * componentBytes
    const count = acc.count as number
    const srcOffset = ((bv.byteOffset as number | undefined) || 0) + ((acc.byteOffset as number | undefined) || 0)
    const srcStride = (bv.byteStride as number | undefined) ?? elementBytes
    const isVertexAttr = vertexAttrAccessors.has(oldAccIdx)
    // Preserve 4-byte element alignment for quantized vertex attributes (e.g. VEC3 of SHORT = 6 bytes -> 8 bytes zero-padded).
    const dstStride = isVertexAttr && (elementBytes % 4 !== 0)
      ? Math.ceil(elementBytes / 4) * 4
      : elementBytes
    const byteLength = count * dstStride
    const bvExtra: Record<string, unknown> = {}
    if (isVertexAttr && dstStride !== elementBytes) bvExtra.byteStride = dstStride
    if (bv.target === 34962 || bv.target === 34963) bvExtra.target = bv.target
    const planned = planView(byteLength, bvExtra)
    if (!planned) return { ok: false, step: 1, why: 'rebuilt GLB exceeds output limit' }
    accPlans.push({ dstOffset: planned.dstOffset, srcOffset, srcStride, dstStride, elementBytes, count })
    const outAcc: Record<string, unknown> = {
      bufferView: planned.bvIdx,
      componentType: acc.componentType,
      count,
      type: acc.type,
    }
    if (acc.normalized === true) outAcc.normalized = true
    if (acc.min !== undefined) outAcc.min = acc.min
    if (acc.max !== undefined) outAcc.max = acc.max
    newAccessors.push(outAcc)
  }

  // 3. Plan ONLY referenced images (stripping PNG/JPEG metadata chunks/segments without copying).
  const newImages: Record<string, unknown>[] = []
  for (const oldImgIdx of imgMap.sorted) {
    const img = srcImages[oldImgIdx]
    const bv = srcBufferViews[img.bufferView as number]
    const from = (bv.byteOffset as number | undefined) || 0
    const raw = bin.subarray(from, from + (bv.byteLength as number))
    const stripped = img.mimeType === 'image/png' ? planPngStrip(raw) : planJpegStrip(raw)
    if (!stripped) return { ok: false, step: 4, why: 'image metadata strip failed' }
    const planned = planView(stripped.totalLength)
    if (!planned) return { ok: false, step: 1, why: 'rebuilt GLB exceeds output limit' }
    imgPlans.push({ dstOffset: planned.dstOffset, srcBase: from, slices: stripped.slices })
    newImages.push({ bufferView: planned.bvIdx, mimeType: img.mimeType })
  }

  // 4. Rebuild samplers, textures, materials, meshes, nodes, single scene (ALL source names dropped; WORLD_GLB_PART_NAMES instead).
  const newSamplers = sampMap.sorted.map(i => scrubWorldJson(srcSamplers[i]) as Record<string, unknown>)
  const newTextures = texMap.sorted.map(i => {
    const out: Record<string, unknown> = { source: imgMap.map.get(srcTextures[i].source as number)! }
    if (isIndex(srcTextures[i].sampler)) out.sampler = sampMap.map.get(srcTextures[i].sampler as number)!
    return out
  })
  const remapMatTex = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(remapMatTex)
    if (!isObject(val)) return val
    const out: Record<string, unknown> = Object.create(null)
    for (const [k, v] of Object.entries(val)) {
      if (isObject(v) && isIndex(v.index) && texMap.map.has(v.index)) {
        const inner = remapMatTex(v) as Record<string, unknown>
        const copy: Record<string, unknown> = Object.create(null)
        Object.assign(copy, inner)
        copy.index = texMap.map.get(v.index)!
        out[k] = copy
      } else {
        out[k] = remapMatTex(v)
      }
    }
    return out
  }
  const newMaterials = matMap.sorted.map(i => remapMatTex(scrubWorldJson(srcMaterials[i])) as Record<string, unknown>)

  // GLTFLoader makes a mesh of one primitive the node itself: its tags are the node's then, and the node's own win.
  // A mesh of several becomes parts under the node, each with the mesh's name and tags.
  const single = (mesh: Record<string, unknown>) => (mesh.primitives as unknown[]).length === 1
  const meshName = (mesh: Record<string, unknown>) => (!single(mesh) && taggedThrough(mesh.extras) ? WORLD_GLB_PART_NAMES.through : partMarker(mesh.name))
  const newMeshes = meshMap.sorted.map(i => {
    const src = srcMeshes[i]
    const primitives = (src.primitives as Record<string, unknown>[]).map(p => {
      const attrs: Record<string, number> = {}
      for (const [k, aIdx] of Object.entries(p.attributes as Record<string, number>)) {
        attrs[k] = accMap.map.get(aIdx)!
      }
      const outP: Record<string, unknown> = { attributes: attrs }
      if (isIndex(p.indices)) outP.indices = accMap.map.get(p.indices)!
      if (isIndex(p.material)) outP.material = matMap.map.get(p.material)!
      if (Array.isArray(p.targets) && p.targets.length > 0) {
        outP.targets = (p.targets as Record<string, number>[]).map(t => {
          const outT: Record<string, number> = {}
          for (const [k, aIdx] of Object.entries(t)) outT[k] = accMap.map.get(aIdx)!
          return outT
        })
      }
      return outP
    })
    const outM: Record<string, unknown> = { primitives }
    if (src.weights !== undefined) outM.weights = src.weights
    const name = meshName(src)
    if (name) outM.name = name
    return outM
  })

  const moved = movedNodes(parsed, bin)
  const nodeName = (i: number): string | undefined => {
    const src = srcNodes[i], mesh = isIndex(src.mesh) ? srcMeshes[src.mesh] : undefined
    const tags = mesh && single(mesh) && isObject(mesh.extras) ? { ...mesh.extras, ...(isObject(src.extras) ? src.extras : {}) } : src.extras
    if (moved.has(i) || taggedThrough(tags)) return WORLD_GLB_PART_NAMES.through
    return partMarker(src.name) ?? (src.name && mesh && meshName(mesh) ? WORLD_GLB_PART_NAMES.plain : undefined)
  }
  const newNodes = nodeMap.sorted.map(i => {
    const src = srcNodes[i]
    const outN: Record<string, unknown> = {}
    if (isIndex(src.mesh)) outN.mesh = meshMap.map.get(src.mesh)!
    if (Array.isArray(src.children) && src.children.length > 0) {
      outN.children = (src.children as number[]).map(c => nodeMap.map.get(c)!)
    }
    if (src.matrix !== undefined) outN.matrix = src.matrix
    if (src.translation !== undefined) outN.translation = src.translation
    if (src.rotation !== undefined) outN.rotation = src.rotation
    if (src.scale !== undefined) outN.scale = src.scale
    if (src.weights !== undefined) outN.weights = src.weights
    const name = nodeName(i)
    if (name) outN.name = name
    return outN
  })

  // Compute exact extensionsUsed / extensionsRequired present in the rebuilt JSON.
  const usedExts = new Set<string>()
  const collectExts = (val: unknown) => {
    if (Array.isArray(val)) { for (const x of val) collectExts(x); return }
    if (!isObject(val)) return
    if (isObject(val.extensions)) for (const k of Object.keys(val.extensions)) if (worldExtensionAllowed(k)) usedExts.add(k)
    for (const v of Object.values(val)) collectExts(v)
  }
  collectExts(newMaterials)
  collectExts(newMeshes)
  collectExts(newNodes)
  const srcUsed = new Set((list(parsed.extensionsUsed) || []).filter(worldExtensionAllowed) as string[])
  const srcReq = new Set((list(parsed.extensionsRequired) || []).filter(worldExtensionAllowed) as string[])
  if (srcUsed.has('KHR_mesh_quantization')) usedExts.add('KHR_mesh_quantization')
  const reqExts = [...srcReq].filter(e => usedExts.has(e))

  const asset = isObject(parsed.asset) ? parsed.asset : {}
  const cleanVer = (v: unknown) => typeof v === 'string' && /^[0-9]{1,3}\.[0-9]{1,3}$/.test(v)
  const sceneName = taggedThrough(srcScenes[0]?.extras) ? WORLD_GLB_PART_NAMES.through : partMarker(srcScenes[0]?.name)
  const gltfOut: Record<string, unknown> = {
    asset: cleanVer(asset.minVersion)
      ? { version: cleanVer(asset.version) ? asset.version : '2.0', minVersion: asset.minVersion }
      : { version: cleanVer(asset.version) ? asset.version : '2.0' },
    scene: 0,
    scenes: [{ ...(sceneName ? { name: sceneName } : {}), nodes: ((srcScenes[0]?.nodes as number[]) || []).map(r => nodeMap.map.get(r)!) }],
    buffers: [{ byteLength: binOffset }],
  }
  if (newBufferViews.length) gltfOut.bufferViews = newBufferViews
  if (newAccessors.length) gltfOut.accessors = newAccessors
  if (newImages.length) gltfOut.images = newImages
  if (newSamplers.length) gltfOut.samplers = newSamplers
  if (newTextures.length) gltfOut.textures = newTextures
  if (newMaterials.length) gltfOut.materials = newMaterials
  if (newMeshes.length) gltfOut.meshes = newMeshes
  if (newNodes.length) gltfOut.nodes = newNodes
  if (usedExts.size) gltfOut.extensionsUsed = [...usedExts].sort()
  if (reqExts.length) gltfOut.extensionsRequired = reqExts.sort()

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltfOut))
  const jsonChunkLen = jsonBytes.length + ((4 - (jsonBytes.length % 4)) % 4)
  if (jsonChunkLen > limits.maxJsonChunkBytes) return { ok: false, step: 2, why: 'rebuilt JSON chunk exceeds limit' }
  const totalBytes = 20 + jsonChunkLen + 8 + binOffset
  if (totalBytes > outCap) return { ok: false, step: 1, why: 'rebuilt GLB exceeds output limit' }

  // PASS 2: allocate ONE zero-filled final buffer and copy every accessor & stripped image slice straight in.
  const out = new Uint8Array(totalBytes)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, GLB_MAGIC, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, totalBytes, true)
  dv.setUint32(12, jsonChunkLen, true)
  dv.setUint32(16, CHUNK_JSON, true)
  out.set(jsonBytes, 20)
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonChunkLen)
  dv.setUint32(20 + jsonChunkLen, binOffset, true)
  dv.setUint32(24 + jsonChunkLen, CHUNK_BIN, true)

  const binBase = 28 + jsonChunkLen
  for (const p of accPlans) {
    const dstStart = binBase + p.dstOffset
    if (p.srcStride === p.elementBytes && p.dstStride === p.elementBytes) {
      out.set(bin.subarray(p.srcOffset, p.srcOffset + p.count * p.elementBytes), dstStart)
    } else {
      for (let i = 0; i < p.count; i++) {
        const from = p.srcOffset + i * p.srcStride
        out.set(bin.subarray(from, from + p.elementBytes), dstStart + i * p.dstStride)
      }
    }
  }
  for (const img of imgPlans) {
    let at = binBase + img.dstOffset
    for (const [s, e] of img.slices) {
      out.set(bin.subarray(img.srcBase + s, img.srcBase + e), at)
      at += e - s
    }
  }

  const verified = validateWorldGlb(out, limits, { forbidAnimations: true })
  if (!verified.ok) return verified
  return { ok: true, bytes: out, stats: verified.stats }
}
