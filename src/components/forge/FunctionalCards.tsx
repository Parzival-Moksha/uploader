'use client'

import { ASSET_CATALOG } from '@/components/scene-lib/constants'
import { catalogThumbUrl } from '@/lib/catalog-thumb-url'
import { functionalThumbnail } from '@/lib/catalog-thumbnail-fallbacks'
import { createSpatialWebObjectFromTemplate, SPATIAL_WEB_ASSET_TEMPLATES } from '@/lib/spatial-web-presets'
import { useOasisStore } from '@/store/oasisStore'
import { AssetCard } from './AssetCard'

// Both galleries use a single Functional tab. Its catalog objects keep their saved type and
// shipped thumbnails, and bypass the model preview (a procedural circle has no GLB).
export const MODEL_CATALOG = ASSET_CATALOG.filter(asset => asset.category !== 'functional')
const functionalAssets = ASSET_CATALOG.filter(asset => asset.category === 'functional')
export const FUNCTIONAL_COUNT = functionalAssets.length + SPATIAL_WEB_ASSET_TEMPLATES.length

export function FunctionalCards({ compact, onPlace }: { compact?: boolean; onPlace?: () => void }) {
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  return (
    <>
      {functionalAssets.map(asset => (
        <AssetCard
          key={asset.id}
          id={asset.id}
          name={asset.name}
          type="spatial"
          thumbnailUrl={catalogThumbUrl(asset.id)}
          compact={compact}
          onClick={() => {
            enterPlacementMode({ type: 'catalog', catalogId: asset.id, name: asset.name, path: asset.path, defaultScale: asset.defaultScale })
            onPlace?.()
          }}
        />
      ))}
      {SPATIAL_WEB_ASSET_TEMPLATES.map(template => (
        <AssetCard
          key={template.id}
          id={template.id}
          name={template.label}
          type="spatial"
          thumbnailUrl={functionalThumbnail({ id: template.id, type: template.type, visualStyle: template.visualStyle })}
          subtitle={template.subtitle}
          accentColor={template.accentColor}
          compact={compact}
          onClick={() => {
            enterPlacementMode({ type: 'spatialWeb', name: template.label, spatialWebObject: createSpatialWebObjectFromTemplate(template) })
            onPlace?.()
          }}
        />
      ))}
    </>
  )
}
