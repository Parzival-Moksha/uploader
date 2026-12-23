import 'server-only'
import { constants } from 'node:fs'
import { lstat, open, opendir, realpath, mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { inspectModel, LOCAL_MODEL_LIMITS } from './model-glb'

// The MCP and HTTP routes can live in separately bundled modules. Share one
// admission window, and take the slot synchronously, before even a world lock.
const local = globalThis as typeof globalThis & { __oasisModelImports?: { busy: boolean; starts: number[] } }
const HOUR = 60 * 60 * 1000
const PER_HOUR = 20
const MAX_STORED = 2 * 1024 ** 3

export async function withModelImport<T>(work: () => Promise<T>): Promise<T> {
  const gate = local.__oasisModelImports ??= { busy: false, starts: [] }
  if (gate.busy) throw new Error('Model import busy, try again.')
  const now = Date.now()
  gate.starts = gate.starts.filter(start => start > now - HOUR)
  if (gate.starts.length >= PER_HOUR) throw new Error('Model import limit reached (20 an hour). Try again later.')
  gate.busy = true
  gate.starts.push(now)
  try { return await work() } finally { gate.busy = false }
}

// Only agent HTTP clients on the local transports. Never infer this capability
// from tool arguments, a browser session, forwarded host, or relay scopes.
export function localModelRequest(headers?: Record<string, string | string[] | undefined>): boolean {
  const host = headers?.host
  return typeof host === 'string' && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)
    && headers?.origin === undefined && headers?.['sec-fetch-site'] === undefined
    && headers?.forwarded === undefined && (headers?.['x-forwarded-host'] ?? host) === host
    && /^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(String(headers?.['x-forwarded-for'] ?? '127.0.0.1'))
}

function inbox() {
  return path.resolve(process.env.OASIS_DATA_DIR || path.join(homedir(), '.oasis'), 'model-inbox')
}

export function modelGuide() {
  return {
    workflow: 'For a custom shape, write and run your own local script to export one self-contained glTF 2.0 binary. Only the GLB goes into the world.',
    steps: [
      'For example, build a cooler housing and a rotor as separate meshes. Put the rotor origin on its axle so it can turn independently.',
      'Work in metres with +Y up, the base on y=0 and the pivot at the origin. Build indexed triangle meshes, normals and UVs.',
      'Draw a texture in code and embed the PNG or JPEG as a bufferView. Use BLEND for glass, MASK for cutouts, doubleSided for thin surfaces. No external files or data URIs.',
      'Animate named nodes with glTF keyframes. Give each clip a unique name. Pick one with clip, or omit it to play the first. loop accepts true (repeat) or false (once).',
      'Example Spin clip: use five rotation keys at 0, 0.5, 1, 1.5 and 2 seconds. For a Z axle use quaternion [0,0,sin(a/2),cos(a/2)] at angles 0, pi/2, pi, 3*pi/2 and 2*pi.',
      'Make the inbox below if needed. Export directly there, then call import_model with its filename or absolute path. Positions are metres, Euler rotations are radians. Size is the unrotated scene bounds at the requested uniform scale.',
      'By default you walk on the actual static, opaque surfaces. If none qualify (all glass or entirely animated), a fixed box at the base blocks the way. Set solid to false for walk-through scenery. Check the returned size and clips before placing another copy.',
      'The placed copy stays on this machine. Shareable worlds need the same file on each installation.',
    ],
    inbox: inbox(),
    limits: { bytes: LOCAL_MODEL_LIMITS.maxFileBytes, triangles: LOCAL_MODEL_LIMITS.maxTriangles, perHour: PER_HOUR, storedBytes: MAX_STORED },
    example: { tool: 'import_model', args: { path: 'cooler.glb', position: [2, 0, -3], rotation: [0, 0.5, 0], scale: 1, clip: 'Spin', loop: true, solid: true } },
  }
}

function fileName(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1024) return ''
  const name = path.basename(value)
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]{0,149}\.glb$/iu.test(name) ||
      /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*\./i.test(name)) return ''
  if (value !== name && (!path.isAbsolute(value) || /[\\/]\.\.?[\\/]|^[\\/]{2}/.test(value)
    || path.relative(inbox(), value) !== name)) return ''
  return name
}

async function readFile(name: string) {
  const dir = inbox()
  const file = path.join(dir, name)
  try {
    if (!(await lstat(dir)).isDirectory() || path.relative(dir, await realpath(dir))) return null
    const stat = await lstat(file, { bigint: true })
    if (!stat.isFile() || stat.nlink !== BigInt(1) || stat.size < BigInt(28) || stat.size > BigInt(LOCAL_MODEL_LIMITS.maxFileBytes)
      || path.relative(dir, await realpath(file)) !== name) return null
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
    try {
      const current = await handle.stat({ bigint: true })
      if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size || current.nlink !== BigInt(1)) return null
      const bytes = Buffer.alloc(Number(current.size))
      for (let at = 0; at < bytes.length;) {
        const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at)
        if (!bytesRead) return null
        at += bytesRead
      }
      const after = await handle.stat({ bigint: true })
      return after.size === current.size && after.mtimeNs === current.mtimeNs ? bytes : null
    } finally { await handle.close() }
  } catch { return null }
}

export async function readModel(input: unknown, clip: unknown) {
  const name = fileName(input)
  const bytes = name && await readFile(name)
  if (!bytes) throw new Error('Use a regular .glb directly in the model inbox shown by get_craft_guide, within the local size limit.')
  const info = inspectModel(bytes)
  if (clip !== undefined && (typeof clip !== 'string' || !info.clips.includes(clip))) {
    throw new Error('Unknown animation. Available clips: ' + (info.clips.join(', ') || 'none'))
  }
  return { bytes, info, label: name.slice(0, -4), clip: typeof clip === 'string' ? clip : info.clips[0] }
}

// Never publish a caller-selected destination or copy from a path after validation.
export async function storeModel(bytes: Buffer) {
  const name = randomUUID() + '.glb'
  const root = path.resolve(process.env.OASIS_PUBLIC_DIR || path.join(process.cwd(), 'public'))
  const dir = path.join(root, 'models', 'imported')
  const file = path.join(dir, name)
  try {
    const base = await realpath(root)
    for (const folder of [path.join(root, 'models'), dir]) {
      await mkdir(folder, { recursive: true })
      if (path.relative(base, await realpath(folder)) !== path.relative(root, folder)) throw new Error()
    }
  } catch { throw new Error('Could not access the local model folder.') }
  let used = bytes.length
  for await (const entry of await opendir(dir)) {
    const stat = await lstat(path.join(dir, entry.name))
    if (!stat.isFile()) throw new Error('Unexpected non-file in the local model folder.')
    used += stat.size
    if (used > MAX_STORED) throw new Error('Model storage full (2 GiB limit). No files were removed.')
  }
  try {
    const handle = await open(file, 'wx')
    try {
      try { await handle.writeFile(bytes) } finally { await handle.close() }
    } catch (error) {
      await unlink(file).catch(() => {})
      throw error
    }
    return { glbPath: '/models/imported/' + name, rollback: () => unlink(file) }
  } catch { throw new Error('Could not store the model in the local Oasis.') }
}
