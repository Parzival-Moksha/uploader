'use client'

// ░▒▓ CRAFTED GALLERY — every crafted scene as a thumbnail, not a list of names ▓▒░
// The Text to 3D tab and the wizard's Craft tab show this: the crafts in the library, newest first, then the starter
// crafts that ship with the Oasis (public/crafted-starter/, scripts/crafted-starter/build.mjs), as a grid of thumbnails
// with a column count (− / +, remembered). A library scene without a thumbnail gets one rendered once and cached
// (useCraftedThumbnailGenerator, /crafted-thumbs); one whose saved thumbnail file is gone (made on another machine, or
// cleaned out) is rendered again (repairMissingThumbnails). One tap on a tile starts placement with a reticle.
// The ⓘ on a tile opens the preview: rotating, with triangles, size and data size.
// × deletes a library scene; starter crafts have none.
// Anorakdev's phone playtest brief (14 Dec): the tab showed the parts already standing in the world, most without a
// picture (a visitor of the deployed Oasis has an empty library), their always-visible × took a palm tree out of the
// world, and placing went through a separate aim-and-place step. Parts in the world are not offered here any more.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { useOasisStore } from '../../store/oasisStore'
import type { CraftedScene } from '../../lib/conjure/types'
import { generateSingleCraftedThumbnail, useCraftedThumbnailGenerator } from '../../hooks/useThumbnailGenerator'
import { AssetCard } from './AssetCard'
import { CraftedPreviewPanel } from './ModelPreview'
import { hasLocalCraftedThumb, localCraftedThumb, localCraftedThumbsVersion, subscribeLocalCraftedThumbs } from '../../lib/forge/crafted-thumb-local'
import { derivePlayerCastSpawn } from '../../lib/player-avatar-runtime'
import { CRAFT_SPAWN_DISTANCE, craftFrame, craftPositionClear } from '../../lib/forge/craft-spawn'
import { getStarterCrafts, loadStarterCrafts, subscribeStarterCrafts } from '../../lib/forge/starter-crafts'
export { STARTER_READ_MS, getStarterCrafts, loadStarterCrafts, resetStarterCraftsForTests } from '../../lib/forge/starter-crafts'

const COLUMNS_KEY = 'oasis.craftedGallery.columns'
const MIN_COLUMNS = 2
const MAX_COLUMNS = 6
const columnListeners = new Set<() => void>()

function readColumns(fallback: number): number {
  try {
    const value = Number(window.localStorage.getItem(COLUMNS_KEY))
    return value >= MIN_COLUMNS && value <= MAX_COLUMNS ? value : fallback
  } catch {
    return fallback
  }
}

function writeColumns(value: number) {
  try { window.localStorage.setItem(COLUMNS_KEY, String(value)) } catch { /* private mode */ }
  columnListeners.forEach(listener => listener())
}

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

// ─── thumbnails a library entry points at but that are gone ─────────────────
// The generator only renders scenes without a thumbnailUrl. A url whose file is missing (404) is checked once
// a session and rendered again; the tile then loads it with a ?v= so the browser doesn't keep the miss.
const checkedThumbs = new Set<string>()
const thumbVersions = new Map<string, number>()
const thumbListeners = new Set<() => void>()
let thumbTick = 0
let repairing = false
const REPAIRS_PER_SESSION = 200

export async function repairMissingThumbnails(scenes: readonly CraftedScene[]): Promise<number> {
  if (repairing || typeof window === 'undefined') return 0
  repairing = true
  let repaired = 0
  try {
    for (const scene of scenes) {
      if (!scene.thumbnailUrl || hasLocalCraftedThumb(scene.id) || checkedThumbs.has(scene.id) || checkedThumbs.size >= REPAIRS_PER_SESSION) continue
      checkedThumbs.add(scene.id)
      const url = scene.thumbnailUrl.startsWith('/') ? `${OASIS_BASE}${scene.thumbnailUrl}` : scene.thumbnailUrl
      const there = await fetch(url, { method: 'HEAD', cache: 'no-store' }).then(res => res.ok).catch(() => true)
      if (there) continue
      await generateSingleCraftedThumbnail(scene)
      thumbVersions.set(scene.id, Date.now())
      thumbTick += 1
      repaired += 1
      thumbListeners.forEach(listener => listener())
    }
  } finally {
    repairing = false
  }
  return repaired
}

/** The starter crafts; read (or read again after a failure) only while `open`, so a closed Craft tab costs nothing. */
export function useStarterCrafts(open = true): CraftedScene[] {
  useEffect(() => { if (open) void loadStarterCrafts() }, [open])
  return useSyncExternalStore(
    subscribeStarterCrafts, getStarterCrafts, getStarterCrafts,
  )
}

/** The library first, newest first, then the starter crafts in their own order; each scene once, none empty. */
export function galleryScenes(library: readonly CraftedScene[], starterScenes: readonly CraftedScene[]): Array<{ scene: CraftedScene; starter: boolean }> {
  const seen = new Set<string>()
  const out: Array<{ scene: CraftedScene; starter: boolean }> = []
  const newest = (a: CraftedScene, b: CraftedScene) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  for (const scene of [...library].sort(newest)) {
    if (seen.has(scene.id) || !scene.objects?.length) continue
    seen.add(scene.id)
    out.push({ scene, starter: false })
  }
  for (const scene of starterScenes) {
    if (seen.has(scene.id) || !scene.objects?.length) continue
    seen.add(scene.id)
    out.push({ scene, starter: true })
  }
  return out
}

/** How many tiles the gallery shows (its tab's label). */
export function useCraftedGalleryCount(open = true): number {
  const sceneLibrary = useOasisStore(s => s.sceneLibrary)
  const starterScenes = useStarterCrafts(open)
  return useMemo(() => galleryScenes(sceneLibrary, starterScenes).length, [sceneLibrary, starterScenes])
}

/**
 * A copy of `scene` stands in this world in front of the player, where a fresh craft starts, pushed on until no piece
 * is on him (craft-spawn.ts). It is not added to the library again. Returns the copy.
 */
export function placeCraftedCopy(scene: CraftedScene, add: (scene: CraftedScene, options?: { library?: boolean }) => void, at = Date.now()): CraftedScene {
  const spawn = derivePlayerCastSpawn(CRAFT_SPAWN_DISTANCE)
  const { from, forward } = craftFrame(spawn.position, derivePlayerCastSpawn(0).position)
  const position = craftPositionClear(scene.objects, spawn.position, from, forward)
  const copy: CraftedScene = { ...scene, id: `${scene.id}-${at.toString(36)}`, position, createdAt: new Date(at).toISOString() }
  add(copy, { library: false })
  return copy
}

export function aimCraft(scene: CraftedScene) {
  useOasisStore.getState().enterPlacementMode({ type: 'crafted', sceneId: scene.id, name: scene.name, craftedScene: scene })
  window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
}

export function CraftedGallery({ onPlaced, defaultColumns = 3, accentColor = '#3B82F6', previewHeight = 320 }: { onPlaced?: () => void; defaultColumns?: number; accentColor?: string; previewHeight?: number }) {
  const sceneLibrary = useOasisStore(s => s.sceneLibrary)
  const placed = useOasisStore(s => s.craftedScenes)
  const starterScenes = useStarterCrafts()
  const deleteFromLibrary = useOasisStore(s => s.deleteFromLibrary)
  const [preview, setPreview] = useState<CraftedScene | null>(null)
  const columns = useSyncExternalStore(
    listener => { columnListeners.add(listener); return () => { columnListeners.delete(listener) } },
    () => readColumns(defaultColumns),
    () => defaultColumns,
  )

  useCraftedThumbnailGenerator()
  useSyncExternalStore(
    listener => { thumbListeners.add(listener); return () => { thumbListeners.delete(listener) } },
    () => thumbTick,
    () => 0,
  )
  // Re-draw when a thumbnail the server would not keep arrives in this page.
  useSyncExternalStore(subscribeLocalCraftedThumbs, localCraftedThumbsVersion, () => 0)

  const items = useMemo(() => galleryScenes(sceneLibrary, starterScenes), [sceneLibrary, starterScenes])
  useEffect(() => { void repairMissingThumbnails(items.filter(item => !item.starter).map(item => item.scene)) }, [items])
  const place = (scene: CraftedScene) => {
    aimCraft(scene)
    onPlaced?.()
  }

  if (preview) {
    return (
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-current/20" data-crafted-preview>
        <CraftedPreviewPanel
          scene={preview}
          onBack={() => setPreview(null)}
          onPlace={scene => { place(scene); setPreview(null) }}
          accentColor={accentColor}
          canvasHeight={previewHeight}
        />
      </div>
    )
  }

  if (!items.length) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-gray-400">
        <div className="mb-1 text-2xl">{'⚙'}</div>
        <div className="text-xs">No crafted scenes yet</div>
        <div className="mt-1 text-[10px] text-gray-500">Describe a scene and hit Craft</div>
      </div>
    )
  }

  const shelves = [
    { title: 'Your Crafts', rows: items.filter(item => !item.starter) },
    { title: 'Curated Starters', rows: items.filter(item => item.starter) },
  ]
  return (
    <div className="space-y-1.5" data-crafted-gallery>
      <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-widest text-gray-500">
        <span>tap to place · ⓘ details</span>
        <span className="flex items-center gap-1">
          <button type="button" aria-label="Fewer columns" disabled={columns <= MIN_COLUMNS} onClick={() => writeColumns(columns - 1)} className="h-4 w-4 rounded border border-white/15 leading-none text-gray-300 hover:bg-white/10 disabled:opacity-30">−</button>
          <span className="w-10 text-center normal-case tracking-normal">{columns} cols</span>
          <button type="button" aria-label="More columns" disabled={columns >= MAX_COLUMNS} onClick={() => writeColumns(columns + 1)} className="h-4 w-4 rounded border border-white/15 leading-none text-gray-300 hover:bg-white/10 disabled:opacity-30">+</button>
        </span>
      </div>
      {shelves.map(({ title, rows }) => rows.length > 0 && (
        <section key={title} data-craft-shelf={title}>
          <h3 className="mb-2 mt-3 text-sm font-bold tracking-wide">{title}</h3>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {rows.map(({ scene, starter: shipped }) => {
          const version = thumbVersions.get(scene.id)
          // A thumbnail the server would not keep (the deployed Oasis) is kept by this page (crafted-thumb-local.ts).
          const local = localCraftedThumb(scene.id)
          const thumb = local || scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`
          return (
          <AssetCard
            key={`${scene.id}:${version || 0}`}
            id={scene.id}
            name={scene.name}
            type="crafted"
            thumbnailUrl={version && !local ? `${thumb.split('?')[0]}?v=${version}` : thumb}
            accentColor={accentColor}
            subtitle={`${scene.objects.length} primitives`}
            compact={columns >= 4}
            isInWorld={Boolean(onPlaced && placed.some(copy => copy.id === scene.id))}
            onClick={() => place(scene)}
            onInfo={() => setPreview(scene)}
            onDelete={shipped || onPlaced ? undefined : () => deleteFromLibrary(scene.id)}
            deleteTitle={`Delete ${scene.name} from the library`}
          />
          )
        })}
          </div>
        </section>
      ))}
    </div>
  )
}
