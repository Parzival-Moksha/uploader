'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AssetCard } from '@/components/forge/AssetCard'
import { galleryScenes, useStarterCrafts } from '@/components/forge/CraftedGallery'
import { MODEL_CATALOG } from '@/components/forge/FunctionalCards'
import { KitChip, KitPanel, KitTextField } from '@/components/ui-kit'
import { catalogThumbUrl } from '@/lib/catalog-thumb-url'
import type { SlideCompanion } from '@/lib/conjure/types'
import { useOasisStore } from '@/store/oasisStore'

/** One whole row of cards. */
const PICTURES_MIN = 170

const shelves = ['Catalog', 'Conjured', 'Crafted'] as const
type Shelf = typeof shelves[number]
interface Item {
  id: string
  name: string
  thumbnailUrl?: string
  companion: SlideCompanion
}

const catalog: Item[] = MODEL_CATALOG.filter(asset => asset.path).map(asset => ({
  id: asset.id,
  name: asset.name,
  thumbnailUrl: catalogThumbUrl(asset.id),
  companion: { kind: 'model', id: asset.id, name: asset.name, path: asset.path, scale: asset.defaultScale ?? 1 },
}))

export function SlideCompanionPicker({ current, onPick, onClose }: {
  current?: SlideCompanion
  onPick: (companion?: SlideCompanion) => void
  onClose: () => void
}) {
  const [shelf, setShelf] = useState<Shelf>('Catalog')
  const [query, setQuery] = useState('')
  const conjured = useOasisStore(s => s.conjuredAssets)
  const library = useOasisStore(s => s.sceneLibrary)
  const starters = useStarterCrafts(shelf === 'Crafted')
  useEffect(() => { window.dispatchEvent(new Event('oasis:load-conjure-registry')) }, [])
  const items = useMemo((): Item[] => {
    if (shelf === 'Catalog') return catalog
    if (shelf === 'Crafted') {
      return galleryScenes(library, starters).map(({ scene }) => ({
        id: scene.id, name: scene.name, thumbnailUrl: scene.thumbnailUrl,
        companion: { kind: 'craft', scene },
      }))
    }
    return [...conjured].reverse().flatMap(asset => {
      if (asset.status !== 'ready' || !asset.glbPath) return []
      const name = asset.displayName || asset.prompt.slice(0, 60)
      return [{
        id: asset.id, name, thumbnailUrl: asset.thumbnailUrl,
        companion: { kind: 'model', id: asset.id, name, path: asset.glbPath, scale: asset.scale },
      }]
    })
  }, [shelf, conjured, library, starters])
  // It opens over the slide strip and must end below the window's top edge: the pictures get the room that is left.
  // In a very low window it comes down over the strip instead.
  const box = useRef<HTMLElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ grid: PICTURES_MIN, down: 0 })
  useLayoutEffect(() => {
    const strip = box.current?.parentElement
    if (!strip) return
    const measure = () => {
      if (!box.current || !grid.current) return
      const room = Math.floor(strip.getBoundingClientRect().top - 16 - (box.current.offsetHeight - grid.current.offsetHeight))
      const next = { grid: Math.min(420, Math.max(PICTURES_MIN, room)), down: Math.max(0, PICTURES_MIN - room) }
      setFit(now => (now.grid === next.grid && now.down === next.down ? now : next))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(strip.parentElement ?? strip)
    watch.observe(box.current!)
    window.addEventListener('resize', measure)
    return () => { watch.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  const needle = query.trim().toLocaleLowerCase()
  const visible = items.filter(item => item.name.toLocaleLowerCase().includes(needle))

  return (
    <section ref={box} aria-label="Gallery companion"
      className="absolute left-0 z-30 w-[30rem] max-w-[85vw]"
      style={{ bottom: `calc(100% + ${8 - fit.down}px)` }}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') onClose()
      }}>
      <KitPanel title="Gallery companion" onClose={onClose}>
        <div className="grid gap-3 text-sm">
          {current && (
            <div className="flex items-center justify-between gap-2">
              <span>{current.kind === 'craft' ? current.scene.name : current.name}</span>
              <KitChip onClick={() => onPick()} tone="danger">Remove</KitChip>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {shelves.map(name => <KitChip key={name} pressed={shelf === name} onClick={() => setShelf(name)}>{name}</KitChip>)}
          </div>
          <KitTextField autoFocus aria-label="Search gallery" placeholder="Search gallery" value={query} onChange={event => setQuery(event.target.value)} />
          <div ref={grid} className="grid auto-rows-max grid-cols-2 gap-2 overflow-auto overscroll-contain sm:grid-cols-3" style={{ height: fit.grid }} data-companion-grid="">
            {visible.map(item => (
              <AssetCard key={item.id} id={item.id} name={item.name} thumbnailUrl={item.thumbnailUrl}
                type={shelf === 'Catalog' ? 'catalog' : shelf === 'Conjured' ? 'conjured' : 'crafted'} compact onClick={() => onPick(item.companion)} />
            ))}
            {visible.length === 0 && <p className="col-span-full">No matching objects.</p>}
          </div>
        </div>
      </KitPanel>
    </section>
  )
}
