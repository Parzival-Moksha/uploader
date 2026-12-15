// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// /api/avatars/list — Runtime disk scan of public/avatars/gallery/*.vrm
//                     + rigged humanoid GLBs in public/conjured/*.glb
// ─═̷─═̷─ॐ─═̷─═̷─ Drop a VRM or rig a conjured character, the Oasis auto-assimilates ─═̷─═̷─ॐ─═̷─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'

import { browserChoiceOf, shippedView, shipsFilter } from '@/lib/only-what-ships-server'
import { SAFE_CONJURED_GLB_RE, conjuredAvatarDisplayName } from '@/lib/forge/conjured-avatar-list'
import { CATALOG_HIDDEN_PATHS } from '@/components/scene-lib/constants'

// Read on every request: Next 14 prerendered this list at build time (the Innkeeper, 28 Nov): avatars added later never showed.
export const dynamic = 'force-dynamic'

const GALLERY_DIR = path.join(process.cwd(), 'public', 'avatars', 'gallery')
const CONJURED_DIR = path.join(process.cwd(), 'public', 'conjured')
const CONJURED_REGISTRY_PATH = path.join(process.cwd(), 'data', 'conjured-registry.json')
const BIPED_BONE_RE = /hips|pelvis|mixamorig/i
const MAX_GLB_JSON_CHUNK_BYTES = 2 * 1024 * 1024

export interface DiskAvatarEntry {
  id: string
  file: string
  name: string
  sizeBytes: number
  /** Public URL when outside /avatars/gallery/ (e.g. /conjured/<id>.glb). */
  url?: string
  /** Origin bucket for UI badges/filtering ('conjured' for rigged conjured GLBs). */
  source?: 'gallery' | 'conjured'
}

interface ConjuredRegistryItem {
  id?: string
  displayName?: string
  prompt?: string
  glbPath?: string
  action?: string
  characterMode?: boolean
  status?: string
  sourceAssetId?: string
  createdAt?: string
}

function fileToId(filename: string): string {
  return filename
    .replace(/\.(vrm|glb)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function fileToDisplayName(filename: string): string {
  const base = filename.replace(/\.vrm$/i, '')
  return base
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Read only the GLB JSON chunk header and verify it contains a rigged bipedal skeleton. */
async function hasRiggedBipedGlbHeader(fullPath: string): Promise<boolean> {
  if (typeof fs.promises.open !== 'function') return false
  let fh: fs.promises.FileHandle | null = null
  try {
    fh = await fs.promises.open(fullPath, 'r')
    const header = Buffer.alloc(20)
    const { bytesRead } = await fh.read(header, 0, 20, 0)
    if (bytesRead < 20) return false
    // Magic "glTF" (0x46546C67) + JSON chunk type 0x4E4F534A ("JSON")
    if (header.readUInt32LE(0) !== 0x46546c67) return false
    const jsonLen = header.readUInt32LE(12)
    const chunkType = header.readUInt32LE(16)
    if (chunkType !== 0x4e4f534a || jsonLen <= 2 || jsonLen > MAX_GLB_JSON_CHUNK_BYTES) return false

    const jsonBuf = Buffer.alloc(jsonLen)
    const chunkRead = await fh.read(jsonBuf, 0, jsonLen, 20)
    if (chunkRead.bytesRead < jsonLen) return false
    const json = JSON.parse(jsonBuf.toString('utf8')) as {
      skins?: Array<{ joints?: unknown[] }>
      nodes?: Array<{ name?: string }>
    }
    if (!Array.isArray(json.skins) || json.skins.length === 0) return false
    const hasJoints = json.skins.some(s => Array.isArray(s.joints) && s.joints.length >= 10)
    if (!hasJoints) return false
    const nodes = Array.isArray(json.nodes) ? json.nodes : []
    return nodes.some(n => typeof n?.name === 'string' && BIPED_BONE_RE.test(n.name))
  } catch {
    return false
  } finally {
    if (fh) await fh.close().catch(() => {})
  }
}

async function scanRiggedConjuredAvatars(ships: (address: string) => boolean): Promise<DiskAvatarEntry[]> {
  if (typeof fs.promises.readFile !== 'function' || typeof fs.promises.lstat !== 'function') return []
  let raw: string
  try {
    raw = await fs.promises.readFile(CONJURED_REGISTRY_PATH, 'utf8')
  } catch {
    return []
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  const items: ConjuredRegistryItem[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { assets?: unknown })?.assets)
      ? ((parsed as { assets: ConjuredRegistryItem[] }).assets)
      : []

  const byId = new Map<string, ConjuredRegistryItem>()
  for (const item of items) {
    if (!item || typeof item.id !== 'string') continue
    byId.set(item.id, item)
  }

  const candidates = items.filter((item): item is ConjuredRegistryItem & { glbPath: string } => {
    if (!item || item.status !== 'ready') return false
    if (item.action !== 'rig' && item.action !== 'animate' && !item.characterMode) return false
    if (typeof item.glbPath !== 'string' || !SAFE_CONJURED_GLB_RE.test(item.glbPath)) return false
    return ships(item.glbPath)
  })

  const verified = await Promise.all(candidates.map(async (item) => {
    const match = SAFE_CONJURED_GLB_RE.exec(item.glbPath)
    if (!match) return null
    const file = match[1]
    const fullPath = path.join(CONJURED_DIR, file)
    try {
      const st = await fs.promises.lstat(fullPath)
      // Reject symlinks — static file serving would follow them and leak adjacent files.
      if (!st.isFile() || st.isSymbolicLink()) return null
      if (!(await hasRiggedBipedGlbHeader(fullPath))) return null
      const parent = item.sourceAssetId ? byId.get(item.sourceAssetId) : undefined
      return {
        id: fileToId(file),
        rawId: item.id || '',
        action: item.action || '',
        sourceAssetId: item.sourceAssetId || '',
        file,
        name: conjuredAvatarDisplayName(item, parent?.displayName),
        sizeBytes: st.size,
        url: item.glbPath,
        source: 'conjured' as const,
        createdAt: item.createdAt || '',
      }
    } catch {
      return null
    }
  }))

  const verifiedList = verified.filter((e): e is NonNullable<typeof e> => e !== null)
  const verifiedRigIds = new Set(verifiedList.filter(e => e.action === 'rig' && e.rawId).map(e => e.rawId))
  // Avoid duplicating an animated child when its parent rig is already verified and listed.
  const valid = verifiedList.filter(e => !(e.action === 'animate' && e.sourceAssetId && verifiedRigIds.has(e.sourceAssetId)))
  // Newest conjured avatars first so fresh Tripo/Meshy rigs appear at the top of the Conjured view.
  valid.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name))

  // Disambiguate colliding display names with the last 4 chars of the asset id.
  const nameCounts = new Map<string, number>()
  for (const entry of valid) {
    const key = entry.name.toLowerCase()
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1)
  }
  return valid.map(({ createdAt: _createdAt, rawId: _rawId, action: _action, sourceAssetId: _sourceAssetId, ...entry }) => {
    if ((nameCounts.get(entry.name.toLowerCase()) || 0) > 1) {
      return { ...entry, name: `${entry.name} (${entry.id.slice(-4)})` }
    }
    return entry
  })
}

export async function GET(request: Request) {
  try {
    // "Only what ships": an avatar the package leaves out (its licence) is not offered.
    const ships = shipsFilter(await shippedView(browserChoiceOf(request)))
    let galleryEntries: DiskAvatarEntry[] = []
    let galleryExists = true
    try {
      await fs.promises.access(GALLERY_DIR)
    } catch {
      galleryExists = false
    }

    if (galleryExists) {
      const dirents = await fs.promises.readdir(GALLERY_DIR, { withFileTypes: true })
      // Reject symlinks — static file serving would follow them and leak adjacent files.
      const entries = await Promise.all(dirents
        // A body whose catalog entry was taken out is not offered either: on the deployed Oasis that is a licence-refused
        // body kept at its address with a stand-in's bytes (VIPE Hero 2723 gave Cool Alien; the phone playtest, 14 Dec).
        .filter(d => d.isFile() && !d.isSymbolicLink() && d.name.toLowerCase().endsWith('.vrm') && ships(`/avatars/gallery/${d.name}`) && !CATALOG_HIDDEN_PATHS.has(`/avatars/gallery/${d.name}`))
        .map(async d => ({
          id: fileToId(d.name),
          file: d.name,
          name: fileToDisplayName(d.name),
          sizeBytes: (await fs.promises.stat(path.join(GALLERY_DIR, d.name))).size,
        })))
      galleryEntries = entries.sort((a, b) => a.name.localeCompare(b.name))
    }

    const conjuredEntries = await scanRiggedConjuredAvatars(ships)
    return NextResponse.json([...galleryEntries, ...conjuredEntries])
  } catch {
    return NextResponse.json([])
  }
}
