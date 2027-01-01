// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// SCENE LIBRARY API — Crafted scenes that outlive their worlds
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//
//   GET  /api/worlds/scene-library  — All saved scenes
//   PUT  /api/worlds/scene-library  — Merge legacy entries or remove one named scene
//   POST /api/worlds/scene-library  — Add a scene (deduplicates)
//
// ░▒▓█ SCENE LIBRARY ROUTE █▓▒░

import { NextResponse } from 'next/server'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { CraftedScene } from '@/lib/conjure/types'

const DATA_DIR = join(process.cwd(), 'data')
const LIBRARY_PATH = join(DATA_DIR, 'scene-library.json')

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
}

// Local deletion markers live alongside the entries, so even a pre-update tab
// replaying after a restart cannot restore one. No scene id on the marker:
// the asset backfill and tools that look up scenes by id also skip it.
function loadLibrary() {
  ensureDir()
  const scenes: CraftedScene[] = []
  const removed = new Set<string>()
  if (existsSync(LIBRARY_PATH)) {
    const rows: (CraftedScene | { removedSceneId: string })[] = JSON.parse(readFileSync(LIBRARY_PATH, 'utf-8'))
    for (const row of rows) {
      if ('id' in row) scenes.push(row)
      else if (typeof row.removedSceneId === 'string') removed.add(row.removedSceneId)
    }
  }
  return { scenes, removed }
}

function saveLibrary(scenes: CraftedScene[], removed: Set<string>): void {
  const markers = Array.from(removed, removedSceneId => ({ removedSceneId }))
  writeFileSync(LIBRARY_PATH, JSON.stringify([...scenes, ...markers], null, 2), 'utf-8')
}

// GET is best effort. An unreadable legacy file must not hide healthy
// database entries. Mutations still call loadLibrary directly and fail closed.
function readLegacyScenes(): CraftedScene[] {
  try { return loadLibrary().scenes } catch { return [] }
}

// GET — all scenes. v1: read from the Asset table (kind='crafted'), filtered
// by viewer-cookie ownership. Local-mode-only JSON fallback: in hosted mode,
// new viewers get [] (otherwise we'd leak every user's legacy scenes from the
// shared scene-library.json blob).
export async function GET() {
  try {
    const { getLocalUserId } = await import('@/lib/local-auth')
    const { prisma } = await import('@/lib/db')
    const ownerId = await getLocalUserId()
    const rows = await prisma.asset.findMany({
      where: { kind: 'crafted', scope: 'user', ownerId },
      orderBy: { updatedAt: 'desc' },
      take: 1000,
    })
    const scenes: CraftedScene[] = []
    let legacyCache: CraftedScene[] | null = null
    const getLegacy = () => legacyCache ?? (legacyCache = readLegacyScenes())
    for (const row of rows) {
      if (row.data) {
        try {
          const parsed = JSON.parse(row.data) as CraftedScene
          if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string') {
            scenes.push(parsed)
            continue
          }
        } catch {}
      }
      // No data blob — backfill not yet populated. Try the legacy file for this id.
      const legacy = getLegacy().find(s => s.id === row.id)
      if (legacy) scenes.push(legacy)
    }
    // Local-mode-only fallback: if the Asset table is empty for this viewer
    // AND we're not in hosted mode, surface the on-disk JSON as legacy content.
    // Hosted mode never falls back — every visitor has a separate cookie
    // identity, and the JSON is a per-instance shared blob that would leak
    // every user's scenes to every fresh visitor.
    if (scenes.length === 0 && process.env.OASIS_MODE !== 'hosted') {
      return NextResponse.json(getLegacy())
    }
    return NextResponse.json(scenes)
  } catch (err) {
    console.warn('[scene-library] Asset-table read failed:', err)
    if (process.env.OASIS_MODE !== 'hosted') return NextResponse.json(readLegacyScenes())
    return NextResponse.json([])
  }
}

// A tile is visible locally before its mirror finishes. Queue saves of the same
// tile in order so cleanup from a cancelled write cannot erase a later re-save.
type PendingMirror = { generation: { cancelled: boolean }; done: Promise<void> }
const pending = new Map<string, PendingMirror>()
const mirrorKey = (ownerId: string, id: string) => JSON.stringify([ownerId, id])

async function saveMirror(scene: CraftedScene, ownerId: string) {
  const key = mirrorKey(ownerId, scene.id)
  const prior = pending.get(key)
  const generation = prior && !prior.generation.cancelled ? prior.generation : { cancelled: false }
  const done = (async () => {
    if (prior) await prior.done.catch(() => {})
    if (generation.cancelled) return
    const { mirrorCraftedScene } = await import('@/lib/forge/library/asset-mirror')
    await mirrorCraftedScene(scene, ownerId)
    if (generation.cancelled) {
      const { prisma } = await import('@/lib/db')
      await prisma.asset.deleteMany({ where: { ownerId, id: scene.id, scope: 'user', kind: 'crafted' } })
    }
  })()
  pending.set(key, { generation, done })
  try { await done } finally {
    if (pending.get(key)?.done === done) pending.delete(key)
  }
}

// PUT — only an explicit removeId authorizes deletion.
export async function PUT(request: Request) {
  try {
    const body = await request.json()
    const { getLocalUserId } = await import('@/lib/local-auth')
    const { prisma } = await import('@/lib/db')
    const ownerId = await getLocalUserId()
    const owned = { kind: 'crafted', scope: 'user', ownerId } as const
    if (typeof body?.removeId === 'string' && body.removeId) {
      // A stale tab deleting one tile must not delete other scenes created since it loaded.
      // Record the local removal before touching the mirror. No await between
      // reading the library and writing it, or a concurrent POST could be lost.
      if (process.env.OASIS_MODE !== 'hosted') {
        const { scenes, removed } = loadLibrary()
        removed.add(body.removeId)
        saveLibrary(scenes.filter(s => s.id !== body.removeId), removed)
      }
      const job = pending.get(mirrorKey(ownerId, body.removeId))
      if (job) job.generation.cancelled = true
      await prisma.asset.deleteMany({ where: { ...owned, id: body.removeId } })
    } else if (Array.isArray(body) && body.every(s => typeof s?.id === 'string' && s.id)) {
      // Old tabs send a snapshot without a revision, even for one thumbnail.
      // An omitted scene may have been added after the tab read the list.
      if (process.env.OASIS_MODE !== 'hosted') {
        const { scenes, removed } = loadLibrary()
        const entries = new Map(scenes.map(s => [s.id, s]))
        const thumbnailsOnly = request.headers.get('X-Oasis-Thumbnail') === '1'
        for (const scene of body) {
          if (removed.has(scene.id)) continue
          const saved = entries.get(scene.id)
          if (thumbnailsOnly) {
            if (saved && !saved.thumbnailUrl && scene.thumbnailUrl) {
              entries.set(scene.id, { ...saved, thumbnailUrl: scene.thumbnailUrl })
            }
          } else {
            entries.set(scene.id, { ...saved, ...scene })
          }
        }
        saveLibrary([...entries.values()], removed)
      }
    } else {
      return NextResponse.json({ error: 'Expected a scene list or a scene to remove' }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

// POST — add or update a scene (upsert by id)
export async function POST(request: Request) {
  try {
    const scene = await request.json() as CraftedScene
    if (typeof scene?.id !== 'string' || !scene.id) return NextResponse.json({ error: 'Missing scene id' }, { status: 400 })
    const { getLocalUserId } = await import('@/lib/local-auth')
    const ownerId = await getLocalUserId()
    const { scenes: library, removed } = loadLibrary()
    const existing = library.findIndex(s => s.id === scene.id)
    if (existing >= 0) {
      library[existing] = scene
    } else {
      library.push(scene)
    }
    removed.delete(scene.id)
    saveLibrary(library, removed)
    try {
      await saveMirror(scene, ownerId)
    } catch (err) {
      console.warn('[scene-library] asset mirror failed for', scene.id, err)
    }
    return NextResponse.json({ ok: true }, { status: 201 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

// ▓▓▓▓【S̸C̸E̸N̸E̸】▓▓▓▓ॐ▓▓▓▓【L̸I̸B̸R̸A̸R̸Y̸】▓▓▓▓
