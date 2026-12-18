'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useConjure } from '@/hooks/useConjure'
import { useCatalogThumbnailGenerator, useCraftedThumbnailGenerator, usePortalThumbnailGenerator } from '@/hooks/useThumbnailGenerator'
import type { ConjuredAsset, CraftedScene } from '@/lib/conjure/types'
import { createSpatialWebObjectFromTemplate, SPATIAL_WEB_ASSET_TEMPLATES } from '@/lib/spatial-web-presets'
import { PORTAL_GATE_VARIANT_DEFS, type PortalAction, type PortalGateVariant } from '@/lib/portal-gates'
import { portalThumbPath } from '@/lib/portal-thumbnails'
import { useOasisStore } from '@/store/oasisStore'
import { ASSET_CATALOG } from '@/components/scene-lib/constants'
import type { AssetDefinition } from '@/components/scene-lib/types'
import { functionalThumbnail, catalogFallbackThumbnail } from '@/lib/catalog-thumbnail-fallbacks'
import { catalogThumbUrl } from '@/lib/catalog-thumb-url'
import { buildAudioPlacementPending } from '@/lib/forge/placement-builders'

import { KitChip, KitSelectField, KitTabs, KitTextField } from '@/components/ui-kit'

import { AssetCard } from './AssetCard'
import { showNotice } from './GlobalNotice'
import { CraftedPreviewPanel, ModelPreviewPanel } from './ModelPreview'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const DEMO_ROUTER_PATH = `${OASIS_BASE}/ab12`.replace(/\/{2,}/g, '/')

export type PaletteTab = 'catalog' | 'portal' | 'spatial' | 'conjured' | 'crafted' | 'media'

interface MediaItem {
  name: string
  url: string
  type: 'image' | 'video' | 'audio'
  size: number
  createdAt: string
}

interface PlacementPaletteProps {
  showConjured?: boolean
  columns?: number
  initialTab?: PaletteTab
  onPlace?: () => void
}

function formatSize(bytes: number): string {
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(bytes / 1024))}KB`
}

function CategoryChip({
  category,
  active,
  onClick,
}: {
  category: string
  active: boolean
  onClick: () => void
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const coverAsset = category === 'all'
    ? ASSET_CATALOG[0]
    : ASSET_CATALOG.find(asset => asset.category === category)
  const label = category.replace(/-/g, ' ')
  // The category's first object, by its own picture (the owner, 28 Nov: a stylized tree on every Create thumbnail).
  const thumbnailUrl = coverAsset ? catalogThumbUrl(coverAsset.id) : (catalogFallbackThumbnail(category) || '')

  return (
    <KitChip pressed={active} onClick={onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px 4px 5px', textTransform: 'capitalize' }}>
      <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded border border-white/10 bg-white/5">
        {thumbnailUrl && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`${OASIS_BASE}${thumbnailUrl}`}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_35%_25%,rgba(253,224,71,0.24),rgba(16,185,129,0.08),rgba(0,0,0,0.1))] text-[9px] font-black text-yellow-100/70">
            {label.slice(0, 1)}
          </span>
        )}
      </span>
      <span className="max-w-28 truncate">{label}</span>
    </KitChip>
  )
}

export function PlacementPalette({ showConjured = true, columns = 3, initialTab = 'catalog', onPlace }: PlacementPaletteProps) {
  const [tab, setTab] = useState<PaletteTab>(initialTab)
  const [category, setCategory] = useState('stylized-nature')
  const [portalActionPreset, setPortalActionPreset] = useState<'load_world' | 'demo_router' | 'create_private' | 'create_public' | 'create_ffa' | 'external_url' | 'locked_message'>('load_world')
  const [portalTargetWorldId, setPortalTargetWorldId] = useState('')
  const [portalExternalUrl, setPortalExternalUrl] = useState('https://conjure.04515.xyz/?portal=true&from=oasis')
  const [portalLockedMessage, setPortalLockedMessage] = useState('This portal is not open yet.')
  const [previewAsset, setPreviewAsset] = useState<AssetDefinition | null>(null)
  const [previewConjured, setPreviewConjured] = useState<ConjuredAsset | null>(null)
  const [previewCrafted, setPreviewCrafted] = useState<CraftedScene | null>(null)
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([])
  const [mediaLoading, setMediaLoading] = useState(false)
  const [mediaKind, setMediaKind] = useState<'image' | 'video' | 'audio'>('image')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { conjuredAssets } = useConjure()
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const worldConjuredAssetIds = useOasisStore(s => s.worldConjuredAssetIds)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const craftedScenes = useOasisStore(s => s.craftedScenes)
  const sceneLibrary = useOasisStore(s => s.sceneLibrary)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const behaviors = useOasisStore(s => s.behaviors)

  useCraftedThumbnailGenerator()
  const catalogThumbGen = useCatalogThumbnailGenerator()
  const portalThumbVersion = usePortalThumbnailGenerator()

  const readyConjured = useMemo(
    () => conjuredAssets.filter(asset => asset.status === 'ready'),
    [conjuredAssets],
  )
  const availableTabs = useMemo(() => ([
    { key: 'catalog' as const, label: 'Catalog', count: ASSET_CATALOG.length },
    { key: 'portal' as const, label: 'Portal', count: PORTAL_GATE_VARIANT_DEFS.length },
    { key: 'spatial' as const, label: 'Functional', count: SPATIAL_WEB_ASSET_TEMPLATES.length },
    ...(showConjured ? [{ key: 'conjured' as const, label: 'Conjured', count: readyConjured.length }] : []),
    { key: 'crafted' as const, label: 'Crafted', count: sceneLibrary.length },
    { key: 'media' as const, label: 'Media', count: mediaItems.length },
  ]), [mediaItems.length, readyConjured.length, sceneLibrary.length, showConjured])

  // The conjured list is loaded only on demand (WorldObjects.tsx useWorldLoader): in a world with nothing conjured
  // placed it never came, and the gallery said "No conjured assets yet" over a full registry (the owner, 16 Dec).
  useEffect(() => {
    if (showConjured) window.dispatchEvent(new Event('oasis:load-conjure-registry'))
  }, [showConjured])

  useEffect(() => {
    if (!showConjured && tab === 'conjured') setTab('catalog')
  }, [showConjured, tab])

  useEffect(() => {
    if (!showConjured && initialTab === 'conjured') {
      setTab('catalog')
      return
    }
    setTab(initialTab)
  }, [initialTab, showConjured])

  const finishPlacement = useCallback(() => {
    onPlace?.()
  }, [onPlace])

  const fetchMedia = useCallback(async () => {
    setMediaLoading(true)
    try {
      const res = await fetch(`${OASIS_BASE}/api/media/list`, { cache: 'no-store' })
      if (res.ok) {
        const json = await res.json() as { items?: MediaItem[] }
        setMediaItems(json.items || [])
      }
    } catch {
      setMediaItems([])
    } finally {
      setMediaLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'media') void fetchMedia()
  }, [fetchMedia, tab])

  const handleUpload = useCallback(async (files: FileList | null) => {
    if (!files) return
    for (const file of Array.from(files)) {
      const formData = new FormData()
      formData.append('file', file)
      await fetch(`${OASIS_BASE}/api/media/upload`, { method: 'POST', body: formData })
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
    await fetchMedia()
  }, [fetchMedia])

  const targetWorlds = worldRegistry.filter(world =>
    world.id !== activeWorldId &&
    world.visibility !== 'core' &&
    world.visibility !== 'template'
  )
  const selectedTarget = portalTargetWorldId
    ? targetWorlds.find(world => world.id === portalTargetWorldId)
    : undefined
  const buildPortalAction = (): PortalAction | undefined => {
    if (portalActionPreset === 'load_world') {
      return selectedTarget
        ? { type: 'load_world', worldId: selectedTarget.id, worldName: selectedTarget.name }
        : undefined
    }
    if (portalActionPreset === 'demo_router') {
      return { type: 'external_url', url: DEMO_ROUTER_PATH, label: 'Demo Router', requiresConfirm: false }
    }
    if (portalActionPreset === 'create_private') {
      return { type: 'create_world', visibility: 'private', promptForName: true, name: 'New Private World' }
    }
    if (portalActionPreset === 'create_public') {
      return { type: 'create_world', visibility: 'public', promptForName: true, name: 'New Public World' }
    }
    if (portalActionPreset === 'create_ffa') {
      return { type: 'create_world', visibility: 'ffa', promptForName: true, name: 'New FFA World' }
    }
    if (portalActionPreset === 'external_url') {
      const url = portalExternalUrl.trim()
      return url ? { type: 'external_url', url, label: 'External world', returnUrl: 'current', requiresConfirm: true } : undefined
    }
    return { type: 'locked_message', message: portalLockedMessage.trim() || 'This portal is not open yet.' }
  }

  if (previewAsset) {
    return (
      <ModelPreviewPanel
        asset={previewAsset}
        onBack={() => setPreviewAsset(null)}
        onPlace={(asset) => {
          enterPlacementMode({ type: 'catalog', catalogId: asset.id, name: asset.name, path: asset.path, defaultScale: asset.defaultScale })
          setPreviewAsset(null)
          finishPlacement()
        }}
        accentColor="#EAB308"
        canvasHeight={360}
      />
    )
  }

  if (previewConjured) {
    return (
      <ModelPreviewPanel
        asset={{
          id: previewConjured.id,
          name: previewConjured.displayName || previewConjured.prompt.slice(0, 40),
          path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : '',
          category: 'props',
          defaultScale: previewConjured.scale ?? 1,
        }}
        onBack={() => setPreviewConjured(null)}
        onPlace={() => {
          enterPlacementMode({
            type: 'conjured',
            name: (previewConjured.displayName || previewConjured.prompt).slice(0, 24),
            path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : undefined,
            defaultScale: previewConjured.scale ?? 1,
          })
          setPreviewConjured(null)
          finishPlacement()
        }}
        accentColor="#F97316"
        canvasHeight={360}
      />
    )
  }

  if (previewCrafted) {
    return (
      <CraftedPreviewPanel
        scene={previewCrafted}
        onBack={() => setPreviewCrafted(null)}
        onPlace={(scene) => {
          enterPlacementMode({ type: 'crafted', sceneId: scene.id, name: scene.name })
          setPreviewCrafted(null)
          finishPlacement()
        }}
        accentColor="#3B82F6"
        canvasHeight={360}
      />
    )
  }

  const portalAction = buildPortalAction()
  const portalSubtitle = portalAction?.type === 'load_world'
    ? selectedTarget?.name || 'choose target'
    : portalAction?.type === 'create_world'
      ? `create ${portalAction.visibility || 'private'}`
      : portalAction?.type === 'external_url'
        ? portalAction.label || 'external URL'
        : 'locked'
  const mediaFiltered = mediaItems.filter(item => item.type === mediaKind)
  const countPlacedMedia = (url: string) => {
    let count = placedCatalogAssets.filter(item =>
      item.imageUrl === url || item.videoUrl === url || item.audioUrl === url
    ).length
    for (const behavior of Object.values(behaviors)) {
      if (behavior?.audioUrl === url) count++
    }
    return count
  }

  return (
    <div className="space-y-3 max-[700px]:space-y-1.5">
      <KitTabs
        tabs={availableTabs.map(item => ({ id: item.key, label: item.count > 0 ? `${item.label} ${item.count}` : item.label }))}
        active={tab}
        onChange={setTab}
      />

      {tab === 'catalog' && (
        <>
          <div className="flex flex-wrap items-center gap-1 max-[700px]:max-h-24 max-[700px]:overflow-y-auto">
            {(() => {
              // ─═̷─ Preferred display order. Stylized-nature + fantasy-props
              // get the front of the rail because they're the highest-velocity
              // "drop something cool" picks for new players. Then platforms
              // (build surfaces), then anything else, and "all" sinks to the
              // back of the line so it stops being the default-look. ─═̷─
              // ─═̷─ Categories from data/asset-catalog-extras.json (the
              // runtime-merged extras pack) — `stylized-nature` and
              // `fantasy-props` are the asset classes the user actually
              // builds with. The base catalog's `nature` / `fantasy` also
              // exist (Kenney packs) but get pushed back. ─═̷─
              const PREFERRED = ['stylized-nature', 'fantasy-props', 'platforms']
              const present = Array.from(new Set(ASSET_CATALOG.map(asset => asset.category)))
              const preferred = PREFERRED.filter(c => present.includes(c))
              const rest = present.filter(c => !PREFERRED.includes(c))
              return [...preferred, ...rest, 'all']
            })().map(item => (
              <CategoryChip
                key={item}
                category={item}
                active={category === item}
                onClick={() => setCategory(item)}
              />
            ))}
            {catalogThumbGen.running && catalogThumbGen.total > 0 && (
              <span className="ml-auto rounded border border-yellow-300/20 px-2 py-1 text-[9px] font-mono text-yellow-100/60">
                thumbs {catalogThumbGen.done}/{catalogThumbGen.total}
              </span>
            )}
          </div>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {ASSET_CATALOG
              .filter(asset => category === 'all' || asset.category === category)
              .map(asset => (
                <AssetCard
                  key={asset.id}
                  id={asset.id}
                  name={asset.name}
                  type="catalog"
                  thumbnailUrl={catalogThumbUrl(asset.id)}
                  fallbackThumbnailUrl={catalogFallbackThumbnail(asset.category)}
                  modelUrl={asset.path}
                  subtitle={asset.category}
                  compact
                  onClick={() => setPreviewAsset(asset)}
                />
              ))}
          </div>
        </>
      )}

      {tab === 'portal' && (
        <>
          <div className="grid gap-2 md:grid-cols-2">
            <KitSelectField
              label="What the portal does"
              value={portalActionPreset}
              onChange={event => setPortalActionPreset(event.target.value as typeof portalActionPreset)}
              options={[
                { value: 'load_world', label: 'Existing world' },
                { value: 'demo_router', label: 'Demo router' },
                { value: 'create_private', label: 'Create private' },
                { value: 'create_public', label: 'Create public' },
                { value: 'create_ffa', label: 'Create FFA' },
                { value: 'external_url', label: 'External URL' },
                { value: 'locked_message', label: 'Locked message' },
              ]}
            />
            {portalActionPreset === 'load_world' && (
              <KitSelectField label="Target world" value={selectedTarget?.id || ''} onChange={event => setPortalTargetWorldId(event.target.value)}>
                <option value="">{targetWorlds.length === 0 ? 'No target worlds' : 'Choose target world'}</option>
                {targetWorlds.map(world => <option key={world.id} value={world.id}>{world.name}</option>)}
              </KitSelectField>
            )}
            {portalActionPreset === 'external_url' && (
              <KitTextField label="Address" value={portalExternalUrl} onChange={event => setPortalExternalUrl(event.target.value)} />
            )}
            {portalActionPreset === 'locked_message' && (
              <KitTextField label="Message" value={portalLockedMessage} onChange={event => setPortalLockedMessage(event.target.value)} />
            )}
          </div>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {PORTAL_GATE_VARIANT_DEFS.map(style => (
              <AssetCard
                key={style.id}
                id={style.id}
                name={style.label}
                type="portal"
                thumbnailUrl={`${portalThumbPath(style.id)}?v=${portalThumbVersion}`}
                accentColor={style.accent}
                subtitle={portalSubtitle}
                compact
                onClick={() => {
                  // "Go to a world" with no world chosen used to do nothing at all (27 Nov, the void door).
                  if (!portalAction) {
                    showNotice(portalActionPreset === 'load_world'
                      ? 'Choose the world this portal goes to first (the list above the portals).'
                      : 'Choose what this portal does first (the list above the portals).', 'warn', { hint: true })
                    return
                  }
                  enterPlacementMode({
                    type: 'portal',
                    name: portalAction.type === 'load_world'
                      ? `Portal to ${selectedTarget?.name || 'world'}`
                      : portalAction.type === 'create_world'
                        ? `Portal to create ${portalAction.visibility || 'private'}`
                        : portalAction.type === 'external_url'
                          ? `Portal to ${portalAction.label || 'external URL'}`
                          : 'Locked portal',
                    portalVariant: style.id as PortalGateVariant,
                    portalAction,
                    portalTargetWorldId: selectedTarget?.id,
                    portalTargetWorldName: selectedTarget?.name,
                    portalDirection: portalAction.type === 'load_world' ? 'two-way' : 'one-way',
                  })
                  finishPlacement()
                }}
              />
            ))}
          </div>
        </>
      )}

      {tab === 'spatial' && (
        <>
          <div className="text-[11px] opacity-70">Functional controls: buttons, sliders, fields, selectors, output panels.</div>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {SPATIAL_WEB_ASSET_TEMPLATES.map(template => (
              <AssetCard
                key={template.id}
                id={template.id}
                name={template.label}
                type="spatial"
                thumbnailUrl={functionalThumbnail({ id: template.id, type: template.type, visualStyle: template.visualStyle })}
                subtitle={template.subtitle}
                accentColor={template.accentColor}
                compact
                onClick={() => {
                  enterPlacementMode({
                    type: 'spatialWeb',
                    name: template.label,
                    spatialWebObject: createSpatialWebObjectFromTemplate(template),
                  })
                  finishPlacement()
                }}
              />
            ))}
          </div>
        </>
      )}

      {tab === 'conjured' && showConjured && (
        readyConjured.length === 0 ? (
          <div className="py-10 text-center text-xs text-white/40">No conjured assets yet.</div>
        ) : (
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {[...readyConjured].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(asset => (
              <AssetCard
                key={asset.id}
                id={asset.id}
                name={asset.displayName || asset.prompt.slice(0, 30)}
                type="conjured"
                thumbnailUrl={asset.thumbnailUrl || undefined}
                modelUrl={asset.glbPath ? `${OASIS_BASE}${asset.glbPath}` : undefined}
                isInWorld={worldConjuredAssetIds.includes(asset.id)}
                accentColor="#F97316"
                subtitle={`${asset.provider} / ${asset.tier}`}
                compact
                onClick={() => setPreviewConjured(asset)}
              />
            ))}
          </div>
        )
      )}

      {tab === 'crafted' && (
        sceneLibrary.length === 0 ? (
          <div className="py-10 text-center text-xs text-white/40">No crafted scenes yet.</div>
        ) : (
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {[...sceneLibrary].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(scene => (
              <AssetCard
                key={scene.id}
                id={scene.id}
                name={scene.name}
                type="crafted"
                thumbnailUrl={scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`}
                isInWorld={craftedScenes.some(item => item.id === scene.id)}
                accentColor="#3B82F6"
                subtitle={`${scene.objects.length} primitives`}
                compact
                onClick={() => setPreviewCrafted(scene)}
              />
            ))}
          </div>
        )
      )}

      {tab === 'media' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {(['image', 'video', 'audio'] as const).map(kind => (
              <KitChip key={kind} pressed={mediaKind === kind} onClick={() => setMediaKind(kind)} style={{ textTransform: 'capitalize' }}>
                {kind}
              </KitChip>
            ))}
            <KitChip className="ml-auto" onClick={() => fileInputRef.current?.click()}>Upload</KitChip>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*"
              multiple
              className="hidden"
              onChange={event => { void handleUpload(event.target.files) }}
            />
          </div>
          {mediaLoading ? (
            <div className="py-10 text-center text-xs text-white/40">Loading media...</div>
          ) : mediaFiltered.length === 0 ? (
            <div className="py-10 text-center text-xs text-white/40">No {mediaKind} files yet.</div>
          ) : (
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {mediaFiltered.map(item => {
                const placedCount = countPlacedMedia(item.url)
                const type = item.type === 'image'
                  ? 'media-image'
                  : item.type === 'video'
                    ? 'media-video'
                    : 'media-audio'
                return (
                  <AssetCard
                    key={item.url}
                    id={item.url}
                    name={item.name}
                    type={type}
                    thumbnailUrl={item.type === 'image' ? item.url : undefined}
                    mediaUrl={item.url}
                    isInWorld={placedCount > 0}
                    subtitle={formatSize(item.size)}
                    accentColor="#EC4899"
                    compact
                    badges={placedCount > 0 ? <span className="text-[8px] text-pink-200/70">{placedCount} placed</span> : undefined}
                    onClick={() => {
                      if (item.type === 'image') {
                        enterPlacementMode({ type: 'image', name: item.name, imageUrl: item.url })
                      } else if (item.type === 'video') {
                        enterPlacementMode({ type: 'video', name: item.name, videoUrl: item.url })
                      } else {
                        enterPlacementMode(buildAudioPlacementPending({
                          name: item.name.replace(/\.[^.]+$/, '') || 'Loudspeaker',
                          audioUrl: item.url,
                        }))
                      }
                      finishPlacement()
                    }}
                  />
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
