/**
 * Collab 4B: the GLB checks shared by the room server and the page (Hacker's spec, 19 Dec:
 * docs/research/2026-12-19_collab-4b-8b-security-spec.md, section 4B). Every number here is his; a change needs his yes.
 *
 * validateCollabGlb runs the spec's seven checks in order on the raw bytes and stops at the first that fails. It
 * decodes nothing (no mesh, no image): it reads the GLB's header, its two chunks and the JSON chunk's counts.
 * No Node or browser-only imports: the page runs the same checks before it parses a file a peer sent.
 */
/** A shipped gallery body (every Oasis has it, so it never travels as a file). The page and the hub share this test. */
const SHIPPED_GALLERY = /^\/avatars\/gallery\/[A-Za-z0-9_\-.]{1,120}\.(?:vrm|glb)$/i

export function isCollabGalleryAvatar(url: string | null | undefined): boolean {
  return typeof url === 'string' && SHIPPED_GALLERY.test(url) && !url.includes('..')
}

export const COLLAB_AVATAR_LIMITS = Object.freeze({
  maxFileBytes: 16 * 1024 * 1024,
  maxRoomBytes: 64 * 1024 * 1024,
  maxServerBytes: 256 * 1024 * 1024,
  maxJsonChunkBytes: 2 * 1024 * 1024,
  maxJsonDepth: 64,
  maxNodes: 2000,
  maxMeshes: 256,
  maxMaterials: 64,
  maxImages: 32,
  maxSkins: 8,
  maxJointsPerSkin: 256,
  maxAccessors: 4096,
  maxVertices: 300_000,
  maxTriangles: 150_000,
  /**
   * Goat's hold of d899ce30, Hacker's numbers (20 Dec): what a viewer's tab allocates, checked before it parses. Every
   * accessor's count*elementSize summed (morph targets included; a sparse one twice, its base and the copy three makes),
   * a count cap for one accessor, morph targets a primitive (Hacker's yes to 64: VRM faces carry 50 and more), each
   * image side, and every image's width*height*4 summed, read from the PNG IHDR or the JPEG SOF.
   */
  maxAccessorCount: 4_000_000,
  maxDecodedAccessorBytes: 64 * 1024 * 1024,
  maxMorphTargets: 64,
  /**
   * Hacker's hold of 9a5f2f15 (A): three packs a geometry's morph targets into one float texture of
   * positions * targets * (position, normal, colour as present) * 4 floats, whatever accessors they name (one shared
   * accessor can be every target). Summed over primitives; a VRoid face is about 18 MB, the gallery's largest 11 MB.
   */
  maxMorphTextureBytes: 128 * 1024 * 1024,
  maxImageSide: 4096,
  maxImagePixelBytes: 160 * 1024 * 1024,
  /**
   * Hacker's rule, 22 Dec, with Goat's addition: three keeps one GPU copy of a picture for every different set of
   * sampler settings and for each use (colour or data), so the pictures are summed again per copy against
   * maxImagePixelBytes. These two cap the lists.
   */
  maxTextures: 256,
  maxSamplers: 256,
  keepMs: 2 * 60 * 60 * 1000,
  /** Uploads: one a seat every 60 s, 3 a seat in its room, 10 an hour an address. */
  seatGapMs: 60_000,
  seatMaxUploads: 3,
  ipUploadsPerHour: 10,
  /** Downloads: 30 a minute an address. */
  ipDownloadsPerMinute: 30,
})

export type CollabGlbCheck =
  | { ok: true; triangles: number; vertices: number }
  | { ok: false; step: number; why: string }

const GLB_MAGIC = 0x46546c67 // 'glTF'
const CHUNK_JSON = 0x4e4f534a
const CHUNK_BIN = 0x004e4942
const ALLOWED_EXTENSIONS = new Set(['KHR_texture_transform', 'KHR_mesh_quantization', 'VRM'])
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_MAGIC = [0xff, 0xd8, 0xff]

const ACCESSOR_TYPE_SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const SPARSE_INDEX_BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4 }

/**
 * The texture slots GLTFLoader (r162) and three-vrm (3.5) load as colour (sRGB); every other slot is data. The VRM 0
 * names are the keys of materialProperties[].textureProperties.
 */
const COLOUR_SLOTS = new Set(['baseColorTexture', 'emissiveTexture', 'sheenColorTexture', 'specularColorTexture',
  'shadeMultiplyTexture', 'shadingShiftTexture', 'matcapTexture', 'rimMultiplyTexture',
  '_MainTex', '_EmissionMap', '_ShadeTexture', '_SphereAdd', '_RimTexture'])

function fail(step: number, why: string): CollabGlbCheck { return { ok: false, step, why } }

/** A sparse part ({bufferView, byteOffset}) whose `bytes` fit inside its bufferView. */
function sparseViewHolds(bufferViews: unknown[], part: Record<string, unknown>, bytes: number): boolean {
  if (!isIndex(part.bufferView) || part.bufferView >= bufferViews.length) return false
  const offset = part.byteOffset === undefined ? 0 : part.byteOffset
  if (!isIndex(offset)) return false
  return offset + bytes <= ((bufferViews[part.bufferView] as Record<string, number>).byteLength)
}

/** The width and height an image's own header declares (PNG IHDR, JPEG SOF), or null when it has none to read. */
export function declaredImageSize(b: Uint8Array, png: boolean): { w: number; h: number } | null {
  let w = 0
  let h = 0
  if (png) {
    // The signature, then IHDR first: its length (13), its type, width and height, big-endian.
    if (b.length < 24 || b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null
    w = (b[16] * 0x1000000) + (b[17] << 16) + (b[18] << 8) + b[19]
    h = (b[20] * 0x1000000) + (b[21] << 16) + (b[22] << 8) + b[23]
  } else {
    const segments = jpegSegments(b)
    const sof = segments?.find(s => s.marker >= 0xc0 && s.marker <= 0xcf && s.marker !== 0xc4 && s.marker !== 0xc8 && s.marker !== 0xcc)
    if (!sof) return null
    // The segment may start with fill bytes: the marker's own FF is the last FF before it.
    let at = sof.start
    while (b[at + 1] === 0xff) at++
    if (at + 9 > b.length) return null
    h = (b[at + 5] << 8) | b[at + 6]
    w = (b[at + 7] << 8) | b[at + 8]
  }
  return w >= 1 && h >= 1 ? { w, h } : null
}
const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const list = (v: unknown): unknown[] | null => (v === undefined ? [] : Array.isArray(v) ? v : null)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function extensionAllowed(name: unknown): boolean {
  if (typeof name !== 'string') return false
  return ALLOWED_EXTENSIONS.has(name) || /^KHR_materials_[A-Za-z0-9_]+$/.test(name) || /^VRMC_[A-Za-z0-9_]+$/.test(name)
}

/** The deepest nesting of objects and arrays in a JSON text, counted before parsing (strings skipped). */
export function jsonDepth(text: string): number {
  let depth = 0
  let deepest = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (inString) {
      if (c === 92) i++ // a backslash: skip the next character
      else if (c === 34) inString = false
      continue
    }
    if (c === 34) inString = true
    else if (c === 123 || c === 91) { depth++; if (depth > deepest) deepest = depth }
    else if (c === 125 || c === 93) depth--
  }
  return deepest
}

/** Any key named uri, at any depth (data: URIs included: a uri of any kind is refused). */
function hasUri(value: unknown, depth = 0): boolean {
  if (depth > 80) return true
  if (Array.isArray(value)) return value.some(v => hasUri(v, depth + 1))
  if (isObject(value)) {
    for (const key of Object.keys(value)) {
      if (key === 'uri') return true
      if (hasUri(value[key], depth + 1)) return true
    }
  }
  return false
}

function startsWith(bytes: Uint8Array, at: number, magic: number[]): boolean {
  if (at + magic.length > bytes.length) return false
  for (let i = 0; i < magic.length; i++) if (bytes[at + i] !== magic[i]) return false
  return true
}

/** Which textures the materials use as colour and which as data (one can be both); null for an index that is not a whole number. */
function textureUses(gltf: Record<string, unknown>): { colour: Set<number>; data: Set<number> } | null {
  const uses = { colour: new Set<number>(), data: new Set<number>() }
  let bad = false
  // The loader also follows an index written as text ("0"), so anything but a whole number is refused (Goat, 22 Dec).
  const mark = (slot: string, index: unknown) => {
    if (isIndex(index)) (COLOUR_SLOTS.has(slot) ? uses.colour : uses.data).add(index)
    else bad = true
  }
  // A texture slot is an object with an index, in the material itself or in any of its extensions.
  const walk = (value: Record<string, unknown>) => {
    for (const [key, inner] of Object.entries(value)) {
      if (!isObject(inner)) continue
      if ('index' in inner) mark(key, inner.index)
      walk(inner)
    }
  }
  for (const material of list(gltf.materials) || []) if (isObject(material)) walk(material)
  const vrm0 = isObject(gltf.extensions) ? gltf.extensions.VRM : undefined
  for (const material of (isObject(vrm0) && list(vrm0.materialProperties)) || []) {
    if (!isObject(material) || !isObject(material.textureProperties)) continue
    for (const [slot, index] of Object.entries(material.textureProperties)) mark(slot, index)
  }
  return bad ? null : uses
}

/** Every GPU copy three makes of the pictures, summed (three's getTextureCacheKey); why the file is refused, or null. */
function textureCopiesRefusal(gltf: Record<string, unknown>, imageBytes: number[], maxBytes: number): string | null {
  const samplers = list(gltf.samplers) || []
  const uses = textureUses(gltf)
  if (!uses) return 'a material with a texture index that is not a whole number'
  const copies = new Set<string>()
  let sum = 0
  for (const [index, texture] of (list(gltf.textures) || []).entries()) {
    if (!isObject(texture)) return 'a texture is not an object'
    if (!isIndex(texture.source) || texture.source >= imageBytes.length) return 'a texture without a valid source'
    // EXT_texture_webp and _avif name another source, and GLTFLoader follows it even when extensionsUsed leaves them out.
    if (texture.extensions !== undefined && (!isObject(texture.extensions) || !Object.keys(texture.extensions).every(extensionAllowed))) return 'a texture with an extension that is not allowed'
    const sampler = texture.sampler === undefined ? {} : isIndex(texture.sampler) ? samplers[texture.sampler] : undefined
    if (!isObject(sampler)) return 'a texture with a bad sampler'
    const { wrapS = 10497, wrapT = 10497, magFilter = 9729, minFilter = 9987 } = sampler
    const settings = [wrapS, wrapT, magFilter, minFilter]
    if (!settings.every(isIndex)) return 'a sampler with a bad setting'
    const data = uses.data.has(index)
    const colour = uses.colour.has(index) || !data // used by nothing: once
    for (const use of [colour && 'colour', data && 'data']) {
      if (!use) continue
      const key = [texture.source, ...settings, use].join()
      if (copies.has(key)) continue
      copies.add(key)
      sum += imageBytes[texture.source]
      if (sum > maxBytes) return `the textures make over ${maxBytes / 1048576} MiB of picture copies`
    }
  }
  return null
}

/** The spec's checks 1-7, in order. bytes is the whole upload. */
export function validateCollabGlb(
  bytes: Uint8Array,
  limits: Readonly<Record<keyof typeof COLLAB_AVATAR_LIMITS, number>> = COLLAB_AVATAR_LIMITS,
): CollabGlbCheck {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // 1. The header: magic glTF, version 2, its length the bytes received.
  if (bytes.length < 12) return fail(1, 'shorter than a GLB header')
  if (view.getUint32(0, true) !== GLB_MAGIC) return fail(1, 'not a GLB (magic)')
  if (view.getUint32(4, true) !== 2) return fail(1, 'not GLB version 2')
  if (view.getUint32(8, true) !== bytes.length) return fail(1, 'the header length is not the bytes received')

  // 2. Chunk 0 JSON (at most 2 MiB), chunk 1 BIN, nothing after it.
  if (bytes.length < 20) return fail(2, 'no JSON chunk')
  const jsonLength = view.getUint32(12, true)
  if (view.getUint32(16, true) !== CHUNK_JSON) return fail(2, 'chunk 0 is not JSON')
  if (jsonLength > limits.maxJsonChunkBytes) return fail(2, `the JSON chunk is over ${limits.maxJsonChunkBytes / 1048576} MiB`)
  const binHeader = 20 + jsonLength
  if (binHeader + 8 > bytes.length) return fail(2, 'no BIN chunk')
  const binLength = view.getUint32(binHeader, true)
  if (view.getUint32(binHeader + 4, true) !== CHUNK_BIN) return fail(2, 'chunk 1 is not BIN')
  const binStart = binHeader + 8
  if (binStart + binLength !== bytes.length) return fail(2, 'bytes after the BIN chunk, or a BIN chunk past the end')

  // 3. The JSON, parsed under a depth cap of 64; buffers: exactly one, with no uri.
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, binHeader)) } catch { return fail(3, 'the JSON chunk is not UTF-8') }
  if (jsonDepth(text) > limits.maxJsonDepth) return fail(3, 'the JSON nests deeper than 64')
  let gltf: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isObject(parsed)) return fail(3, 'the JSON is not an object')
    gltf = parsed
  } catch { return fail(3, 'the JSON does not parse') }
  const buffers = list(gltf.buffers)
  if (!buffers || buffers.length !== 1 || !isObject(buffers[0])) return fail(3, 'not exactly one buffer')
  if ('uri' in buffers[0]) return fail(3, 'the buffer has a uri')

  // 4. No uri anywhere; every image from a bufferView, PNG or JPEG, its bytes starting with that format's magic.
  if (hasUri(gltf)) return fail(4, 'a uri in the JSON')
  const bufferViews = list(gltf.bufferViews)
  if (!bufferViews) return fail(4, 'bufferViews is not a list')
  const images = list(gltf.images)
  if (!images) return fail(4, 'images is not a list')

  // 5. (checked before the images' magic, which reads through them) Every bufferView inside the BIN chunk.
  for (const bv of bufferViews) {
    if (!isObject(bv)) return fail(5, 'a bufferView is not an object')
    const offset = bv.byteOffset === undefined ? 0 : bv.byteOffset
    if (bv.buffer !== 0 || !isIndex(offset) || !isIndex(bv.byteLength)) return fail(5, 'a bufferView with a bad buffer, offset or length')
    if (offset + bv.byteLength > binLength) return fail(5, 'a bufferView past the end of the BIN chunk')
  }
  let pixelBytes = 0
  const imageBytes: number[] = []
  for (const image of images) {
    if (!isObject(image)) return fail(4, 'an image is not an object')
    if (!isIndex(image.bufferView) || image.bufferView >= bufferViews.length) return fail(4, 'an image without a bufferView')
    const bv = bufferViews[image.bufferView] as Record<string, number>
    const at = binStart + (bv.byteOffset || 0)
    if (image.mimeType === 'image/png') { if (!startsWith(bytes, at, PNG_MAGIC) || bv.byteLength < 8) return fail(4, 'an image/png that is not a PNG') }
    else if (image.mimeType === 'image/jpeg') { if (!startsWith(bytes, at, JPEG_MAGIC) || bv.byteLength < 3) return fail(4, 'an image/jpeg that is not a JPEG') }
    else return fail(4, 'an image that is neither image/png nor image/jpeg')
    // What the viewer's decoder will allocate: the size the image's own header declares (a 16k x 16k PNG is a few KB).
    const size = declaredImageSize(bytes.subarray(at, at + bv.byteLength), image.mimeType === 'image/png')
    if (!size) return fail(4, 'an image whose size cannot be read from its header')
    if (size.w > limits.maxImageSide || size.h > limits.maxImageSide) return fail(4, `an image over ${limits.maxImageSide} pixels a side`)
    imageBytes.push(size.w * size.h * 4)
    pixelBytes += size.w * size.h * 4
    if (pixelBytes > limits.maxImagePixelBytes) return fail(4, 'the images decode to over 160 MiB')
  }

  // 6. Extensions: KHR_materials_*, KHR_texture_transform, KHR_mesh_quantization, VRM, VRMC_* only.
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    const names = list(gltf[key])
    if (!names) return fail(6, `${key} is not a list`)
    // typeof first: String() of a parsed {"toString":1} throws (Goat's read of d899ce30).
    for (const name of names) if (!extensionAllowed(name)) return fail(6, `extension not allowed: ${typeof name === 'string' ? name.slice(0, 40) : typeof name}`)
  }

  // 7. Counts.
  const counted: Array<[string, number]> = [['nodes', limits.maxNodes], ['meshes', limits.maxMeshes], ['materials', limits.maxMaterials],
    ['images', limits.maxImages], ['skins', limits.maxSkins], ['accessors', limits.maxAccessors],
    ['textures', limits.maxTextures], ['samplers', limits.maxSamplers]]
  for (const [key, max] of counted) {
    const items = list(gltf[key])
    if (!items) return fail(7, `${key} is not a list`)
    if (items.length > max) return fail(7, `${key}: ${items.length} over ${max}`)
  }
  const copiesRefusal = textureCopiesRefusal(gltf, imageBytes, limits.maxImagePixelBytes)
  if (copiesRefusal) return fail(7, copiesRefusal)
  for (const skin of list(gltf.skins) || []) {
    if (!isObject(skin)) return fail(7, 'a skin is not an object')
    const joints = list(skin.joints)
    if (!joints || joints.length > limits.maxJointsPerSkin) return fail(7, `a skin with over ${limits.maxJointsPerSkin} joints`)
  }
  const accessors = list(gltf.accessors) || []
  // Every accessor, used or not (attributes, morph targets, skins, animation samplers): a known type, a count under
  // the cap, inside its bufferView with its stride; without a bufferView only when sparse (three allocates
  // count*itemSize for it, zero-filled: Goat's 1 KB file declaring 5e7 MAT4s). The sum is the decoded budget.
  let decoded = 0
  for (const accessor of accessors) {
    if (!isObject(accessor)) return fail(7, 'an accessor is not an object')
    const itemSize = typeof accessor.type === 'string' ? ACCESSOR_TYPE_SIZE[accessor.type] : undefined
    const componentBytes = isIndex(accessor.componentType) ? COMPONENT_BYTES[accessor.componentType] : undefined
    if (!itemSize || !componentBytes) return fail(7, 'an accessor with a bad type or componentType')
    const count = accessor.count
    if (!isIndex(count) || count < 1 || count > limits.maxAccessorCount) return fail(7, `an accessor count that is not 1-${limits.maxAccessorCount}`)
    const elementBytes = itemSize * componentBytes
    const byteOffset = accessor.byteOffset === undefined ? 0 : accessor.byteOffset
    if (!isIndex(byteOffset)) return fail(7, 'an accessor with a bad byteOffset')
    const sparse = accessor.sparse
    if (accessor.bufferView === undefined) {
      if (!isObject(sparse)) return fail(7, 'an accessor without a bufferView that is not sparse')
      if (byteOffset !== 0) return fail(7, 'a byteOffset without a bufferView')
    } else {
      const bv = isIndex(accessor.bufferView) && accessor.bufferView < bufferViews.length ? bufferViews[accessor.bufferView] as Record<string, unknown> : null
      if (!bv) return fail(7, 'an accessor with a bad bufferView')
      const stride = bv.byteStride === undefined ? elementBytes : bv.byteStride
      if (!isIndex(stride) || stride < elementBytes || stride > 252) return fail(7, 'an accessor whose bufferView stride does not hold it')
      if (byteOffset + (count - 1) * stride + elementBytes > (bv.byteLength as number)) return fail(7, 'an accessor past the end of its bufferView')
    }
    decoded += count * elementBytes
    if (sparse !== undefined) {
      if (!isObject(sparse) || !isObject(sparse.indices) || !isObject(sparse.values)) return fail(7, 'a sparse accessor without indices and values')
      const n = sparse.count
      if (!isIndex(n) || n < 1 || n > count) return fail(7, 'a sparse count that is not 1 to the accessor count')
      const indexBytes = isIndex(sparse.indices.componentType) ? SPARSE_INDEX_BYTES[sparse.indices.componentType] : undefined
      if (!indexBytes) return fail(7, 'sparse indices with a bad componentType')
      if (!sparseViewHolds(bufferViews, sparse.indices, n * indexBytes)) return fail(7, 'sparse indices past their bufferView')
      if (!sparseViewHolds(bufferViews, sparse.values, n * elementBytes)) return fail(7, 'sparse values past their bufferView')
      // three copies a sparse accessor's base before it writes the values in: count it again.
      if (accessor.bufferView !== undefined) decoded += count * elementBytes
    }
    if (decoded > limits.maxDecodedAccessorBytes) return fail(7, `the accessors decode to over ${limits.maxDecodedAccessorBytes / 1048576} MiB`)
  }
  const countOf = (index: unknown): number | null => {
    if (!isIndex(index) || index >= accessors.length) return null
    const accessor = accessors[index]
    return isObject(accessor) && isIndex(accessor.count) ? accessor.count : null
  }
  let vertices = 0
  let triangles = 0
  let morphTexture = 0
  for (const mesh of list(gltf.meshes) || []) {
    if (!isObject(mesh)) return fail(7, 'a mesh is not an object')
    const primitives = list(mesh.primitives)
    if (!primitives) return fail(7, 'a mesh without a primitives list')
    for (const primitive of primitives) {
      if (!isObject(primitive) || !isObject(primitive.attributes)) return fail(7, 'a primitive without attributes')
      const positions = countOf(primitive.attributes.POSITION)
      if (positions === null) return fail(7, 'a primitive without a POSITION count')
      const targets = list(primitive.targets)
      if (!targets) return fail(7, 'a primitive whose targets is not a list')
      if (targets.length > limits.maxMorphTargets) return fail(7, `a primitive with over ${limits.maxMorphTargets} morph targets`)
      for (const target of targets) {
        if (!isObject(target)) return fail(7, 'a morph target is not an object')
        for (const index of Object.values(target)) if (countOf(index) === null) return fail(7, 'a morph target naming no accessor')
      }
      if (targets.length) {
        // three's own count (WebGLMorphtargets: colour 3, else normal 2, else 1), so colour alone counts as 3 (Hacker).
        const normals = targets.some(target => isObject(target) && 'NORMAL' in target)
        const colours = targets.some(target => isObject(target) && 'COLOR_0' in target)
        morphTexture += positions * targets.length * (colours ? 3 : normals ? 2 : 1) * 16
        if (morphTexture > limits.maxMorphTextureBytes) return fail(7, 'the morph targets make a texture over 128 MiB')
      }
      vertices += positions
      const drawn = primitive.indices === undefined ? positions : countOf(primitive.indices)
      if (drawn === null) return fail(7, 'a primitive with bad indices')
      const mode = primitive.mode === undefined ? 4 : primitive.mode
      if (mode === 4) triangles += Math.floor(drawn / 3)
      else if (mode === 5 || mode === 6) triangles += Math.max(0, drawn - 2)
      else if (!isIndex(mode) || mode > 6) return fail(7, 'a primitive with a bad mode')
      if (vertices > limits.maxVertices) return fail(7, `over ${limits.maxVertices} vertices`)
      if (triangles > limits.maxTriangles) return fail(7, `over ${limits.maxTriangles} triangles`)
    }
  }
  return { ok: true, triangles, vertices }
}

// ---------------------------------------------------------------------------------------------------------------------
// The metadata strip (Hacker's read of 4B, 19 Dec): what a file says about its maker stays on the maker's PC. The page
// runs it before the upload and the room server again before it stores, so every peer gets only the stripped bytes.

export type CollabGlbStrip =
  | { ok: true; bytes: Uint8Array; triangles: number; vertices: number }
  | { ok: false; step: number; why: string }

/**
 * No 'animations' (Hacker's hold of 9a5f2f15, B): a body moves with the Oasis's own clips, and three copies a normalized
 * output accessor once per channel, so one accessor named by thousands of channels is gigabytes in a viewer's tab.
 */
const TOP_LEVEL_KEYS = ['asset', 'scene', 'scenes', 'nodes', 'meshes', 'materials', 'textures', 'images', 'samplers', 'accessors',
  'bufferViews', 'buffers', 'skins', 'cameras', 'extensions', 'extensionsUsed', 'extensionsRequired']
/** VRM 0.x meta keeps its title, the licence and the allowed uses (the misspelt "Ussage" keys are the format's own). */
const VRM0_META_KEYS = ['title', 'licenseName', 'allowedUserName', 'violentUssageName', 'sexualUssageName', 'commercialUssageName']
/** VRM 1.0 meta keeps its name, the licence and the allowed uses. */
const VRM1_META_KEYS = ['name', 'avatarPermission', 'allowExcessivelyViolentUsage', 'allowExcessivelySexualUsage', 'commercialUsage',
  'allowPoliticalOrReligiousUsage', 'allowAntisocialOrHateUsage', 'creditNotation', 'allowRedistribution', 'modification']
/** three-vrm refuses a VRM 1.0 body without this licenseUrl; it is the format's own licence page, not the maker's. */
const VRM1_LICENSE_URL = 'https://vrm.dev/licenses/1.0/'
/** PNG chunks kept: the image itself and how to colour it. Text, time, EXIF and ICC (it carries a name) go. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB'])

/**
 * A name as peers see it: the last part of a path (no folders, so no user name from C:\Users\...), nothing from an @
 * on, then only A-Z a-z 0-9 space _ . - and at most 64 characters. three-vrm maps bones by node index, not by name.
 */
export function cleanCollabName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const last = value.split(/[\\/:]/).filter(Boolean).pop() || ''
  return last.split('@')[0].replace(/[^A-Za-z0-9 _.-]/g, '_').slice(0, 64)
}

/**
 * The author a credit-required licence asks peers to keep (VRM 0 CC_BY*, VRM 1 creditNotation "required"; Hacker, 20 Dec):
 * plain text only (control, format and line-break characters gone), at most 64 characters. Shown as text, never markup.
 */
export function cleanCollabCredit(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64).trim()
  return text || undefined
}

/** The credit a stripped file carries (VRM 0 author or VRM 1 authors), for the page's "travels with your avatar". */
export function collabGlbCredit(bytes: Uint8Array): string | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))) as Record<string, unknown>
    const ext = isObject(gltf.extensions) ? gltf.extensions : {}
    const v0 = isObject(ext.VRM) && isObject(ext.VRM.meta) ? ext.VRM.meta.author : undefined
    const v1 = isObject(ext.VRMC_vrm) && isObject(ext.VRMC_vrm.meta) && Array.isArray(ext.VRMC_vrm.meta.authors) ? ext.VRMC_vrm.meta.authors : []
    const all = [v0, ...v1].map(cleanCollabCredit).filter((a): a is string => !!a)
    return all.length ? all.join(', ').slice(0, 200) : null
  } catch { return null }
}

/** A licence or allowed-use value: a boolean or one word of the format's own (an enum), else dropped. */
function cleanWord(value: unknown): string | boolean | undefined {
  if (typeof value === 'boolean') return value
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,48}$/.test(value) ? value : undefined
}

function pick(from: Record<string, unknown>, keys: string[], nameKey: string): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null)
  for (const key of keys) {
    const value = key === nameKey ? cleanCollabName(from[key]) : cleanWord(from[key])
    if (value !== undefined) out[key] = value
  }
  return out
}

/** Every extras gone, every name and materialName cleaned, extensions outside the allowlist gone. */
function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub)
  if (!isObject(value)) return value
  const out: Record<string, unknown> = Object.create(null) // a key named __proto__ stays a plain key
  for (const [key, v] of Object.entries(value)) {
    if (key === 'extras') continue
    if (key === 'name' || key === 'materialName') {
      const name = cleanCollabName(v)
      if (name !== undefined) out[key] = name
      continue
    }
    if (key === 'extensions' && isObject(v)) {
      const kept: Record<string, unknown> = Object.create(null)
      for (const [ext, body] of Object.entries(v)) if (extensionAllowed(ext)) kept[ext] = scrub(body)
      out[key] = kept
      continue
    }
    out[key] = scrub(v)
  }
  return out
}

/** VRM meta down to its name, licence and allowed uses; the free-text fields VRM keeps outside meta go too. */
function scrubVrm(extensions: unknown): void {
  if (!isObject(extensions)) return
  const v0 = extensions.VRM
  if (isObject(v0)) {
    delete v0.exporterVersion
    if (isObject(v0.meta)) {
      const author = /^CC_BY/.test(String(cleanWord(v0.meta.licenseName) ?? '')) ? cleanCollabCredit(v0.meta.author) : undefined
      v0.meta = pick(v0.meta, VRM0_META_KEYS, 'title')
      if (author) (v0.meta as Record<string, unknown>).author = author
    }
    const groups = isObject(v0.secondaryAnimation) ? v0.secondaryAnimation.boneGroups : undefined
    if (Array.isArray(groups)) for (const group of groups) if (isObject(group)) delete group.comment
  }
  const v1 = extensions.VRMC_vrm
  if (isObject(v1)) {
    if (isObject(v1.meta)) {
      const licensed = v1.meta.licenseUrl === VRM1_LICENSE_URL
      const authors = v1.meta.creditNotation === 'required' && Array.isArray(v1.meta.authors)
        ? v1.meta.authors.map(cleanCollabCredit).filter((a): a is string => !!a).slice(0, 4)
        : []
      const meta = pick(v1.meta, VRM1_META_KEYS, 'name')
      if (licensed) meta.licenseUrl = VRM1_LICENSE_URL
      if (authors.length) meta.authors = authors
      v1.meta = meta
    }
    const expressions = v1.expressions
    if (isObject(expressions) && isObject(expressions.custom)) {
      const renamed: Record<string, unknown> = Object.create(null)
      for (const [key, body] of Object.entries(expressions.custom)) {
        const name = cleanCollabName(key)
        if (name && !(name in renamed)) renamed[name] = body
      }
      expressions.custom = renamed
    }
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** A PNG with only PNG_KEEP's chunks (and nothing after IEND), or null when its chunks do not walk. */
export function stripPngMetadata(b: Uint8Array): Uint8Array | null {
  if (!startsWith(b, 0, PNG_MAGIC)) return null
  const parts = [b.subarray(0, 8)]
  let i = 8
  while (i + 12 <= b.length) {
    const length = b[i] * 0x1000000 + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]
    if (length > b.length - i - 12) return null
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7])
    if (!/^[A-Za-z]{4}$/.test(type) || (i === 8 && type !== 'IHDR')) return null
    const end = i + 12 + length
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end))
    if (type === 'IEND') return concat(parts)
    i = end
  }
  return null
}

export interface JpegSegment { marker: number; start: number; end: number }

/**
 * A JPEG's segments in order (an SOS segment runs through its scan's entropy data), ending at EOI; null when it does
 * not walk. strict refuses fill bytes, standalone markers between segments and bytes after EOI.
 */
export function jpegSegments(b: Uint8Array, strict = false): JpegSegment[] | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  const out: JpegSegment[] = [{ marker: 0xd8, start: 0, end: 2 }]
  let i = 2
  while (i < b.length) {
    if (b[i] !== 0xff) return null
    let at = i
    while (b[at + 1] === 0xff) { if (strict) return null; at++ }
    const m = b[at + 1]
    if (m === undefined || m === 0x00 || m === 0xd8) return null
    if (m === 0xd9) {
      out.push({ marker: m, start: i, end: at + 2 })
      return strict && at + 2 !== b.length ? null : out
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      if (strict) return null
      out.push({ marker: m, start: i, end: at + 2 })
      i = at + 2
      continue
    }
    if (at + 4 > b.length) return null
    const length = (b[at + 2] << 8) | b[at + 3]
    if (length < 2 || at + 2 + length > b.length) return null
    let end = at + 2 + length
    if (m === 0xda) {
      while (end < b.length) {
        if (b[end] !== 0xff) { end++; continue }
        const next = b[end + 1]
        if (next === 0x00 || (next !== undefined && next >= 0xd0 && next <= 0xd7)) { end += 2; continue }
        break
      }
    }
    out.push({ marker: m, start: i, end })
    i = end
  }
  return null // no EOI
}

/** A JPEG without its APP1-APP15 (EXIF, XMP, ICC, Photoshop...) and COM segments, nothing after EOI; null if it does not walk. */
export function stripJpegMetadata(b: Uint8Array): Uint8Array | null {
  const segments = jpegSegments(b)
  if (!segments) return null
  return concat(segments.filter(s => !(s.marker >= 0xe1 && s.marker <= 0xef) && s.marker !== 0xfe).map(s => b.subarray(s.start, s.end)))
}

/**
 * The file as peers may see it: validateCollabGlb first, then the JSON re-written (every extras gone, asset only
 * {version, minVersion}, VRM meta only its name, licence and allowed uses, every name cleaned, only known top-level keys
 * and allowed extensions), the BIN chunk rebuilt view by view (bytes no view names are left out, each image without
 * its metadata chunks or segments), both chunks padded to 4, the lengths re-written, and validateCollabGlb again.
 */
export function stripCollabGlb(bytes: Uint8Array, limits = COLLAB_AVATAR_LIMITS): CollabGlbStrip {
  const first = validateCollabGlb(bytes, limits)
  if (!first.ok) return first
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLength = view.getUint32(12, true)
  const bin = bytes.subarray(20 + jsonLength + 8)
  const parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as Record<string, unknown>

  const scrubbed = scrub(parsed) as Record<string, unknown>
  const asset = isObject(parsed.asset) ? parsed.asset : {}
  const version = (v: unknown) => typeof v === 'string' && /^[0-9]{1,3}\.[0-9]{1,3}$/.test(v)
  const gltf: Record<string, unknown> = Object.create(null)
  gltf.asset = version(asset.minVersion)
    ? { version: version(asset.version) ? asset.version : '2.0', minVersion: asset.minVersion }
    : { version: version(asset.version) ? asset.version : '2.0' }
  for (const key of TOP_LEVEL_KEYS) if (key !== 'asset' && key in scrubbed) gltf[key] = scrubbed[key]
  scrubVrm(gltf.extensions)

  const bufferViews = (gltf.bufferViews || []) as Array<Record<string, unknown>>
  const imageMime = new Map<number, unknown>()
  for (const image of (gltf.images || []) as Array<Record<string, unknown>>) imageMime.set(image.bufferView as number, image.mimeType)
  const parts: Uint8Array[] = []
  let offset = 0
  for (let i = 0; i < bufferViews.length; i++) {
    const bv = bufferViews[i]
    const from = (bv.byteOffset as number | undefined) || 0
    let data: Uint8Array | null = bin.subarray(from, from + (bv.byteLength as number))
    const mime = imageMime.get(i)
    if (mime !== undefined) {
      data = mime === 'image/png' ? stripPngMetadata(data) : stripJpegMetadata(data)
      if (!data) return { ok: false, step: 4, why: 'an image whose chunks or segments do not read' }
    }
    const pad = (4 - (data.length % 4)) % 4
    if (offset + data.length + pad > limits.maxFileBytes) return { ok: false, step: 2, why: 'the rebuilt BIN chunk is over the file limit' }
    bufferViews[i] = { ...bv, byteOffset: offset, byteLength: data.length }
    parts.push(data)
    if (pad) parts.push(new Uint8Array(pad))
    offset += data.length + pad
  }
  gltf.buffers = [{ byteLength: offset }]

  const json = new TextEncoder().encode(JSON.stringify(gltf))
  const jsonChunk = json.length + ((4 - (json.length % 4)) % 4)
  const total = 20 + jsonChunk + 8 + offset
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, GLB_MAGIC, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, total, true)
  dv.setUint32(12, jsonChunk, true)
  dv.setUint32(16, CHUNK_JSON, true)
  out.set(json, 20)
  out.fill(0x20, 20 + json.length, 20 + jsonChunk)
  dv.setUint32(20 + jsonChunk, offset, true)
  dv.setUint32(24 + jsonChunk, CHUNK_BIN, true)
  out.set(concat(parts), 28 + jsonChunk)
  const check = validateCollabGlb(out, limits)
  if (!check.ok) return check
  return { ok: true, bytes: out, triangles: check.triangles, vertices: check.vertices }
}
