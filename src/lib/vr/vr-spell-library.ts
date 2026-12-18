import type { useOasisStore } from '@/store/oasisStore'
import type { CraftedScene } from '@/lib/conjure/types'
import type { LibraryAsset } from '@/lib/forge/library/types'
import { CRAFT_SPAWN_DISTANCE, craftPositionClear } from '@/lib/forge/craft-spawn'
import { buildAudioPlacementPending, buildImagePlacementPending, buildOwnPicturePlacementPending, buildVideoPlacementPending } from '@/lib/forge/placement-builders'
import { placeMediaHere } from '@/lib/forge/place-media-here'
import type { Page, Site } from './vr-spell-shelf'

const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
type State = ReturnType<typeof useOasisStore.getState>
type AudioVisual = 'image' | 'video' | 'audio'
type MediaItem = { name: string; url: string; type: AudioVisual; shipped?: boolean; made?: boolean }
export type LibraryPage = 'catalog' | `group:${string}` | 'crafts' | 'conjured' | AudioVisual

export const libraryTools: { id: LibraryPage; name: string; icon: string; sub: string }[] = [
  { id: 'catalog', name: 'Object Gallery', icon: '◇', sub: 'Browse the catalog by category.' },
  { id: 'crafts', name: 'Starter Crafts', icon: '⌂', sub: 'Place a starter craft or a copy of a saved scene.' },
  { id: 'conjured', name: 'Conjured 3D Library', icon: '✦', sub: 'Place a finished model.' },
  { id: 'image', name: 'Pictures', icon: '▧', sub: 'Place a picture from the library.' },
  { id: 'video', name: 'Videos', icon: '▷', sub: 'Place a video screen.' },
  { id: 'audio', name: 'Audio Library', icon: '♫', sub: 'Put a sound on a loudspeaker.' },
]

export function placeVrSound(s: State, site: Site, name: string, audioUrl: string) {
  const item = buildAudioPlacementPending({ name, audioUrl })
  const id = s.placeCatalogAssetAt(item.catalogId!, name, item.path!, item.defaultScale!, site.position, audioUrl)
  if (id) s.setObjectBehavior(id, { audioUrl, audioLoop: true, audioMuted: false, audioState: 'playing' })
}

function placeCraft(s: State, scene: CraftedScene, site: Site) {
  const [x, y, z] = site.position, fx = -Math.sin(site.yaw), fz = -Math.cos(site.yaw)
  const from: [number, number] = [x - fx * 3, z - fz * 3]
  const at: Site['position'] = [from[0] + fx * CRAFT_SPAWN_DISTANCE, y, from[1] + fz * CRAFT_SPAWN_DISTANCE]
  const position = craftPositionClear(scene.objects, at, from, [fx, fz])
  if (site.surfaceAt) position[1] = site.surfaceAt(position[0], position[2])
  s.addCraftedScene({ ...scene, position, createdAt: new Date().toISOString(), id: scene.id + '-' + Date.now().toString(36) }, { library: false })
}

export function vrSpellLibrary(redraw: () => void) {
  let catalog: LibraryAsset[] = [], crafts: CraftedScene[] = [], media: MediaItem[] = []
  let pending: AbortController | null = null, failed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  function cancel() {
    pending?.abort(); pending = null
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  async function load(id: LibraryPage) {
    cancel()
    failed = false
    if (id.startsWith('group:')) return
    if (id === 'conjured') {
      // As in WizardConsole, worlds without placed conjures load the registry on demand.
      window.dispatchEvent(new Event('oasis:load-conjure-registry'))
      return
    }
    const url = id === 'catalog' ? '/api/library/list?limit=2000' :
      id === 'crafts' ? '/crafted-starter/scenes.json' : '/api/media/list'
    const request = new AbortController()
    pending = request
    timer = setTimeout(() => {
      if (request === pending) { cancel(); failed = true; redraw() }
    }, 10000)
    try {
      const response = await fetch(base + url, { cache: 'no-store', signal: request.signal })
      if (!response.ok) throw new Error('library')
      const data = await response.json()
      if (request !== pending) return
      if (id === 'catalog') {
        catalog = (data.assets as LibraryAsset[]).filter(a => a?.id && a.path && ['glb', 'gltf', 'vrm'].includes(a.kind))
      } else if (id === 'crafts') {
        crafts = (data.scenes as CraftedScene[]).filter(scene => scene?.id && Array.isArray(scene.objects) && scene.objects.length)
      } else media = (data.items as MediaItem[]).filter(item => item?.type === id && item.url && item.name)
    } catch { if (pending === request) failed = true }
    finally {
      if (request === pending) { cancel(); redraw() }
    }
  }
  function page(id: LibraryPage, s: State, hosted: boolean): Page {
    const title = libraryTools.find(row => row.id === id)?.name || id.slice(6)
    const rows: Page['rows'] = []
    const notice = 'Press an item to place it three metres ahead.'
    if (pending) return { title, notice: 'Loading…', rows }
    if (failed) return { title, notice: 'The library did not load.', rows: [{ name: 'Try again', icon: '↻', hit: 'pick:retry', run: () => { void load(id); redraw() } }] }
    if (id === 'catalog') {
      const groups = new Map<string, number>()
      for (const asset of catalog) {
        const name = asset.category || 'Other'
        groups.set(name, (groups.get(name) || 0) + 1)
      }
      for (const [name, count] of groups) rows.push({ name, icon: '◇', tag: String(count), hit: 'pick:group:' + name, next: `group:${name}` })
      return { title, rows, notice: 'Choose a category.' }
    }
    if (id.startsWith('group:')) {
      for (const a of catalog) if ('group:' + (a.category || 'Other') === id) rows.push({
        hit: 'pick:catalog:' + a.id, icon: '◇', name: a.name, sub: a.shortLabel || a.description || '',
        apply: ({ position }) => s.placeCatalogAssetAt(a.id, a.name, a.path, a.defaultScale || 1, position),
      })
      return { title, rows, notice, back: 'catalog' }
    }
    if (id === 'conjured') {
      for (const a of s.conjuredAssets) {
        if (a.status !== 'ready' || !a.glbPath) continue
        const name = a.displayName || a.prompt || 'Conjured model'
        const path = base + a.glbPath
        rows.push({ name, icon: '✦', hit: 'pick:conjured:' + a.id,
          apply: ({ position }) => s.placeCatalogAssetAt('conjured-' + a.id, name, path, a.scale ?? 1, position) })
      }
    } else if (id === 'crafts') {
      const seen = new Set<string>()
      for (const scene of [...crafts, ...s.sceneLibrary]) {
        if (!scene.objects?.length || seen.has(scene.id)) continue
        seen.add(scene.id)
        rows.push({ hit: 'pick:craft:' + scene.id, name: scene.name || scene.prompt || 'Craft', tag: String(scene.objects.length) + ' pieces', icon: '⌂',
          apply: site => placeCraft(s, scene, site) })
      }
      return { title, rows, notice: 'Place a copy at least six metres ahead.' }
    } else {
      const items = media.slice()
      if (id === 'image') for (const image of s.generatedImages) {
        items.push({ name: image.title || image.prompt || 'Picture', url: image.url, type: 'image', made: true })
      }
      for (const item of items) {
        if (item.type !== id) continue
        const name = item.name.replace(/\.[^.]+$/, '').slice(0, 40) || title
        rows.push({ name, hit: 'pick:' + id + ':' + item.url, icon: id === 'image' ? '▧' : id === 'audio' ? '♫' : '▷',
          apply: site => {
            if (id === 'audio') placeVrSound(s, site, name, item.url)
            else if (id === 'video') void placeMediaHere(buildVideoPlacementPending({ name, videoUrl: item.url }), ready => s.placeVideoAt(name, item.url, site.position, ready.imageFrameStyle, ready.imageFrameThickness, ready.mediaOpacity, ready.imagePlacement, true))
            else {
              const pic = hosted || (!item.made && !item.shipped) ? buildOwnPicturePlacementPending(name, item.url)
                : buildImagePlacementPending({ name, imageUrl: item.url })
              void placeMediaHere(pic, ready => s.placeImageAt(name, item.url, site.position, ready.imageFrameStyle, ready.imageFrameThickness, ready.mediaOpacity, ready.imagePlacement, true))
            }
          } })
      }
    }
    return { title, rows, notice }
  }
  return { load, cancel, page }
}
