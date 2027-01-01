// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// WIZARD CONSOLE — The Forge's conjuring interface
// ─═̷─═̷─ॐ─═̷─═̷─{ Speak the spell, choose the forge, cast into being }─═̷─═̷─ॐ─═̷─═̷─
// Draggable/resizable popup (follows CuratorStreamPopup pattern)
// Three providers, one dream. Text goes in, GLB comes out.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { isFixedStudioBoard } from '@/lib/studio/fixed-board'
import { createPortal } from 'react-dom'
import { useConjure } from '../../hooks/useConjure'
import { useOasisStore } from '../../store/oasisStore'
import { pictureChoiceLabel } from '../../lib/picture-providers'
import { PicturePicker, usePicturePick } from './PicturePicker'
import { useLayer } from '@/lib/ui-kit/layers'
import { PROVIDERS, REMESH_PRESETS, LIGHT_INTENSITY_MAX, LIGHT_INTENSITY_STEP, type ProviderName, type ConjuredAsset, type ConjureStatus, type CraftedScene, type RemeshQuality, type WorldLightType, type GeneratedImage } from '../../lib/conjure/types'
import type { PlacementPending, PlacementVfxType } from '../../lib/forge/placement-types'
import { dispatch } from '../../lib/event-bus'
import { useContext } from 'react'
import { SKY_BACKGROUNDS } from '../scene-lib/constants'
import { SettingsContext } from '../scene-lib/contexts'
import { DeleteConfirmModal } from './DeleteConfirmModal'
import { AvatarGallery } from './AvatarGallery'
import type { AssetDefinition } from '../scene-lib/types'
import { awardXp } from '../../hooks/useXp'
import { ModelPreviewPanel, CraftedPreviewPanel } from './ModelPreview'
import { generateSingleCraftedThumbnail, useCraftedThumbnailGenerator, useCatalogThumbnailGenerator, usePortalThumbnailGenerator } from '../../hooks/useThumbnailGenerator'
import { usePricing, getConjurePriceKey } from '../../hooks/usePricing'
import { CRAFT_INTERRUPT_HEADER, craftStreamEnd, craftStopLine } from '../../lib/craft-limits'
import { extractPartialCraftData } from '../../lib/craft-stream'
import { beginCraft } from '../../lib/craft-activity'
import { addToSceneLibrary, getSceneLibrary } from '../../lib/forge/scene-library'
import { derivePlayerCastSpawn } from '../../lib/player-avatar-runtime'
import { STREAM_DISTANCE, craftPlacement, streamStart } from '../../lib/forge/craft-spawn'
import { findMissingLocalGeneratedImageIds, localGeneratedImageExists } from '../../lib/generated-images'
import { useUILayer } from '@/lib/input-manager'
import { AssetCard, RegenAllButton } from './AssetCard'
import { DeleteButton } from './DeleteButton'
import { getAgentWindowRendererMeta } from '../../lib/agent-window-renderers'
import { deriveAvatarAnchoredWindowPlacement } from '../../lib/agent-avatar-utils'
import { getLiveObjectTransform } from '../../lib/live-object-transforms'
import { PORTAL_GATE_VARIANT_DEFS, type PortalGateVariant } from '../../lib/portal-gates'
import { portalThumbPath } from '../../lib/portal-thumbnails'
import { EnvironmentTab } from './wizard/EnvironmentTab'
import { CatalogCategories } from './wizard/CatalogCategories'
import { RemeshPresetMenu } from './wizard/shared'
import { KitButton, KitCard, KitChip, KitPanel, KitSelectField, KitTabs, KitTextField, KitTileButton, kitConfirm } from '@/components/ui-kit'
import { WIZARD_DOCK_MARGIN, getWizardDockWidth, setWizardDockOpen, setWizardDockWidth, useWizardDockVersion, wizardDockGeometry } from '@/lib/forge/wizard-dock'
import { requestCatalogThumbnails } from '../../hooks/useUnifiedThumbnailQueue'
import {
  buildAudioPlacementPending,
  buildImagePlacementPending,
  buildPortalActionForPreset,
  buildPortalPlacementPending,
  buildVideoPlacementPending,
  portalPlacementSubtitle,
  type PortalActionPreset,
} from '../../lib/forge/placement-builders'
import { PortalTransitionSettingsPanel } from './PortalTransitionSettingsPanel'
import { FunctionalCards, FUNCTIONAL_COUNT, MODEL_CATALOG } from './FunctionalCards'
import { useOasisCapabilities } from '@/lib/oasis-mode-client'
import { MusicBody } from './spelltabs/bodies/MusicBody'
import { VideoBody } from './spelltabs/bodies/VideoBody'
import { functionalThumbnail, catalogFallbackThumbnail } from '@/lib/catalog-thumbnail-fallbacks'
import { catalogThumbUrl } from '@/lib/catalog-thumb-url'
import { CRAFT_MODEL_OPTIONS, craftChoices, isSubscription } from '../../lib/craft-models'
import { REALTIME_SPELL_ID, SPELL_DEFS, SUMMON_HARNESSES, spellTileSrc, type SpellId } from '../../lib/spellbook'
import { useFeatureKey } from '../../lib/feature-keys-client'
import { isLocalOasisPage } from '../../lib/oasis-profile'
import { isRetiredAgentWindow } from '../../lib/agent-window-types'
import { Roll } from '@/components/ui-kit/Roll'
import { CONJURE_PORTAL_URL } from '@/lib/oasis-origins'
import { deleteFromLibrary, uploadToLibrary } from '@/lib/media/library-files'
import { showNotice } from './GlobalNotice'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const DEMO_ROUTER_PATH = `${OASIS_BASE}/ab12`.replace(/\/{2,}/g, '/')

function readCols(key: string, fallback: number): number {
  try { const v = parseInt(localStorage.getItem(`oasis-wizard-cols-${key}`) || ''); return v >= 1 && v <= 6 ? v : fallback } catch { return fallback }
}

interface ConfirmDeleteState {
  requestId: string
  itemName: string
  placedCount?: number
  worldCount?: number
  loadingUsage?: boolean
  onConfirm: () => void | Promise<void>
}

// ═══════════════════════════════════════════════════════════════════════════════
// STATUS BADGE — Visual feedback for conjuration progress
// ═══════════════════════════════════════════════════════════════════════════════

const STATUS_STYLES: Record<ConjureStatus, { bg: string; text: string; label: string }> = {
  queued: { bg: 'rgba(156, 163, 175, 0.2)', text: '#9CA3AF', label: 'Queued' },
  generating: { bg: 'rgba(251, 191, 36, 0.2)', text: '#FBBF24', label: 'Forging...' },
  refining: { bg: 'rgba(168, 85, 247, 0.2)', text: '#A855F7', label: 'Refining' },
  downloading: { bg: 'rgba(59, 130, 246, 0.2)', text: '#3B82F6', label: 'Pulling' },
  ready: { bg: 'rgba(34, 197, 94, 0.2)', text: '#22C55E', label: 'Ready' },
  failed: { bg: 'rgba(239, 68, 68, 0.2)', text: '#EF4444', label: 'Failed' },
}

function StatusBadge({ status, progress }: { status: ConjureStatus; progress: number }) {
  const style = STATUS_STYLES[status]
  const isActive = status === 'generating' || status === 'refining' || status === 'downloading'
  return (
    <div
      className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${isActive ? 'animate-pulse' : ''}`}
      style={{ background: style.bg, color: style.text }}
    >
      {style.label}{isActive && progress > 0 ? ` ${Math.round(progress)}%` : ''}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ASSET THUMBNAIL — <img> with graceful emoji fallback
// ─═̷─═̷─ Every creation deserves a face, even if the portrait isn't ready yet ─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

function _AssetThumb({ fallback }: { src: string; fallback: string; alt: string }) {
  return <span className="text-xl opacity-30">{fallback}</span>
}

// ═══════════════════════════════════════════════════════════════════════════════
// LIGHT TOOLTIP — styled HTML tooltip for light type buttons
// Native title= is ugly single-line garbage. This is The Forge.
// ═══════════════════════════════════════════════════════════════════════════════

const LIGHT_TOOLTIPS: Record<string, { icon: string; name: string; tagline: string; details: string[] }> = {
  directional: {
    icon: '☀️', name: 'Directional (Sun)',
    tagline: 'Parallel rays from infinitely far away',
    details: ['Casts real shadows', 'Azimuth + Elevation controls', 'The main outdoor light source'],
  },
  ambient: {
    icon: '🌤️', name: 'Ambient',
    tagline: 'Uniform light from everywhere',
    details: ['No shadows, no direction', 'Fills dark areas so nothing is pure black', 'Start low: 0.3–1.0'],
  },
  hemisphere: {
    icon: '🌗', name: 'Hemisphere',
    tagline: 'Sky color above, ground color below',
    details: ['Natural gradient lighting', 'Mimics outdoor atmosphere', 'Great for nature scenes'],
  },
  environment: {
    icon: '🌐', name: 'IBL (Image-Based)',
    tagline: 'Uses the sky background as a light source',
    details: ['Realistic PBR reflections', 'Makes metallic materials shine', 'Usually keep one per scene'],
  },
  point: {
    icon: '💡', name: 'Point',
    tagline: 'Radiates equally in all directions',
    details: ['Like a light bulb', 'Place near objects for local highlights', '3D-positioned in world'],
  },
  spot: {
    icon: '🔦', name: 'Spot',
    tagline: 'Cone-shaped beam aimed at a target',
    details: ['Angle controls cone width', 'Azimuth + Elevation aim direction', 'Intensity up to 5000 — dramatic'],
  },
}

function LightTooltipWrap({ type, children, className }: { type: string; children: React.ReactNode; className?: string }) {
  const [show, setShow] = useState(false)
  const tip = LIGHT_TOOLTIPS[type]
  if (!tip) return <>{children}</>
  return (
    <div className={className || 'relative'} onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      {children}
      {show && (
        <div
          className="absolute z-[9999] bottom-full left-1/2 mb-2 pointer-events-none"
          style={{ transform: 'translateX(-50%)' }}
        >
          <div
            className="w-52 rounded-lg p-2.5 text-[10px] leading-relaxed shadow-lg"
            style={{
              background: 'rgba(8, 8, 12, 0.92)',
              border: '1px solid rgba(250, 204, 21, 0.15)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-sm">{tip.icon}</span>
              <span className="text-[11px] font-semibold text-yellow-300">{tip.name}</span>
            </div>
            <div className="text-gray-300 mb-1.5">{tip.tagline}</div>
            {tip.details.map((d, i) => (
              <div key={i} className="flex items-start gap-1 text-gray-400">
                <span className="text-yellow-500/60 text-[8px] mt-[2px]">▸</span>
                <span>{d}</span>
              </div>
            ))}
          </div>
          {/* Arrow */}
          <div
            className="w-2 h-2 mx-auto"
            style={{
              background: 'rgba(8, 8, 12, 0.92)',
              borderRight: '1px solid rgba(250, 204, 21, 0.15)',
              borderBottom: '1px solid rgba(250, 204, 21, 0.15)',
              transform: 'rotate(45deg) translateY(-4px)',
            }}
          />
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// GALLERY ITEM — Each conjured asset in the grid
// ═══════════════════════════════════════════════════════════════════════════════

function GalleryItem({ asset, onDelete, onRequestDelete, onPreview, isInWorld, onPlace, onTexture, onRemesh, onRig, onRename, pricing }: {
  asset: ConjuredAsset
  onDelete: (id: string) => void
  onRequestDelete?: (id: string, name: string) => void
  onPreview?: (asset: ConjuredAsset) => void
  isInWorld: boolean
  onPlace: (id: string) => void
  onTexture?: (id: string) => void
  onRemesh?: (id: string, quality: RemeshQuality) => void
  onRig?: (id: string) => void
  onRename?: (id: string, name: string) => void
  pricing?: Record<string, number>
}) {
  const provider = PROVIDERS.find(p => p.name === asset.provider)
  const isActive = !['ready', 'failed'].includes(asset.status)
  const fileSizeKB = asset.metadata?.fileSizeBytes ? (asset.metadata.fileSizeBytes / 1024).toFixed(0) : null
  const [remeshOpen, setRemeshOpen] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState(asset.displayName || asset.prompt)
  const displayLabel = asset.displayName || asset.prompt

  // ░▒▓ Determine which post-processing buttons to show ▓▒░
  // Texture: Meshy-only (Tripo textures during generation with pbr: true)
  const canTexture = asset.status === 'ready' && asset.provider === 'meshy'
    && asset.tier === 'preview' && asset.action !== 'texture'
  // Remesh: Meshy + Tripo — any ready asset that isn't already a remesh
  const canRemesh = asset.status === 'ready'
    && (asset.provider === 'meshy' || asset.provider === 'tripo')
    && asset.action !== 'remesh'
  // Rig: Meshy + Tripo — only character-mode assets (humanoids conjured for rigging)
  // Lineage: base → rig. Rig = anim now (library animations handle dance moves)
  const canRig = asset.status === 'ready'
    && (asset.provider === 'meshy' || asset.provider === 'tripo')
    && asset.action !== 'rig' && asset.action !== 'animate'
    && asset.characterMode === true

  return (
    <div
      className={`relative rounded-lg border overflow-hidden group transition-all duration-200 hover:scale-[1.02] ${
        asset.status === 'ready' ? 'cursor-pointer' : ''
      }`}
      style={{
        background: 'rgba(20, 20, 20, 0.8)',
        borderColor: asset.status === 'ready'
          ? 'rgba(34, 197, 94, 0.3)'
          : asset.status === 'failed'
            ? 'rgba(239, 68, 68, 0.3)'
            : 'rgba(255, 255, 255, 0.08)',
      }}
      onClick={() => {
        if (asset.status === 'ready') onPreview?.(asset)
      }}
    >
      {/* Thumbnail / placeholder */}
      <div className="aspect-square flex items-center justify-center relative overflow-hidden"
        style={{ background: 'rgba(0, 0, 0, 0.4)' }}
      >
        {asset.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.thumbnailUrl.startsWith('http') ? asset.thumbnailUrl : `${OASIS_BASE}${asset.thumbnailUrl}`} alt={asset.displayName || asset.prompt} className="w-full h-full object-cover" />
        ) : isActive ? (
          <div className="flex flex-col items-center gap-1">
            <div className="text-2xl animate-spin-slow">✨</div>
            {asset.progress > 0 && (
              <div className="w-3/4 h-1 bg-gray-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-orange-500 transition-all duration-500 rounded-full"
                  style={{ width: `${asset.progress}%` }}
                />
              </div>
            )}
          </div>
        ) : asset.status === 'ready' ? (
          <div className="flex flex-col items-center gap-1">
            <div className="text-3xl text-green-400/60">&#9878;</div>
            {fileSizeKB && (
              <div className="text-[9px] text-gray-400 font-mono">{fileSizeKB} KB</div>
            )}
          </div>
        ) : (
          <div className="text-2xl text-red-500">&#10006;</div>
        )}

        {/* Delete button (top-right, on hover) — with confirmation */}
        <DeleteButton
          onClick={(e) => {
            e.stopPropagation()
            const name = asset.displayName || asset.prompt?.slice(0, 30) || asset.id
            if (onRequestDelete) onRequestDelete(asset.id, name)
            else onDelete(asset.id)
          }}
          title={`Delete ${displayLabel}`}
        />

        {/* Tier + action badge (top-left) */}
        <div className="absolute top-1 left-1 text-[8px] font-mono px-1 py-0.5 rounded bg-black/60 text-gray-500 opacity-0 group-hover:opacity-100 transition-opacity">
          {asset.action && asset.action !== 'conjure' ? asset.action : asset.tier}
        </div>
      </div>

      {/* Info — click name to rename */}
      <div className="p-1.5">
        {isEditing ? (
          <input
            autoFocus
            className="text-[10px] text-gray-200 bg-gray-800/80 border border-gray-600 rounded px-1 py-0.5 w-full font-mono outline-none focus:border-orange-500/50"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={() => {
              setIsEditing(false)
              const trimmed = editName.trim()
              if (trimmed && trimmed !== (asset.displayName || asset.prompt) && onRename) {
                onRename(asset.id, trimmed)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') { setEditName(asset.displayName || asset.prompt); setIsEditing(false) }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <div
            className="text-[10px] text-gray-300 truncate cursor-pointer hover:text-orange-300 transition-colors"
            title={`${displayLabel} (click to rename)`}
            onClick={(e) => { e.stopPropagation(); setIsEditing(true); setEditName(asset.displayName || asset.prompt) }}
          >
            {displayLabel}
          </div>
        )}
        <div className="flex items-center justify-between mt-1">
          <div className="flex items-center gap-1">
            <span className="text-[9px] text-gray-400 font-mono">{provider?.displayName || asset.provider}</span>
            {asset.action === 'rig' && (
              <span className="px-1 py-px rounded text-[7px] font-mono bg-amber-500/20 text-amber-400 border border-amber-500/30">{'\u2699'}rig</span>
            )}
            {asset.action === 'animate' && (
              <span className="px-1 py-px rounded text-[7px] font-mono bg-green-500/20 text-green-400 border border-green-500/30">{'\uD83C\uDFC3'}anim</span>
            )}
          </div>
          <StatusBadge status={asset.status} progress={asset.progress} />
        </div>
        {asset.status === 'failed' && asset.errorMessage && (
          <div className="text-[9px] text-red-400/70 mt-0.5 truncate" title={asset.errorMessage}>
            {asset.errorMessage}
          </div>
        )}
        {asset.completedAt && (
          <div className="text-[8px] text-gray-500 mt-0.5 font-mono">
            {new Date(asset.completedAt).toLocaleDateString()}
          </div>
        )}

        {/* ░▒▓ Action buttons row ▓▒░ */}
        {asset.status === 'ready' && (
          <div className="flex gap-1 mt-1">
            {/* Place — always available, allows multiple copies of same asset */}
            <button
              onClick={(e) => { e.stopPropagation(); onPlace(asset.id) }}
              className="flex-1 text-[10px] py-0.5 rounded border transition-colors font-mono text-emerald-400/70 border-emerald-500/20 hover:text-emerald-300 hover:border-emerald-500/40 bg-emerald-500/5"
            >
              + place{isInWorld ? ' another' : ''}
            </button>

            {/* Texture button — for untextured meshy previews */}
            {canTexture && onTexture && (
              <button
                onClick={(e) => { e.stopPropagation(); onTexture(asset.id) }}
                className="text-[10px] py-0.5 px-1.5 rounded border transition-colors font-mono text-purple-400/80 border-purple-500/20 hover:text-purple-300 hover:border-purple-500/40 bg-purple-500/5"
                title={`Add PBR textures (${pricing?.post_texture ?? 0.5} cr)`}
              >
                Texture <span className="text-[8px] opacity-60">{pricing?.post_texture ?? 0.5}cr</span>
              </button>
            )}

            {/* Remesh button — for textured meshy assets */}
            {canRemesh && onRemesh && (
              <div className="relative">
                <KitChip
                  pressed={remeshOpen}
                  onClick={(e) => { e.stopPropagation(); setRemeshOpen(!remeshOpen) }}
                  className="!py-0.5 !px-1.5 !text-[10px]"
                  title={`Retopologize (${pricing?.post_remesh ?? 0.25} cr)`}
                >
                  Remesh <span className="text-[8px] opacity-60">{pricing?.post_remesh ?? 0.25}cr</span> &#9660;
                </KitChip>
                {remeshOpen && (
                  <RemeshPresetMenu
                    onSelect={(quality) => {
                      setRemeshOpen(false)
                      onRemesh(asset.id, quality)
                    }}
                  />
                )}
              </div>
            )}

            {/* ░▒▓ Rig button — breathe a skeleton into the sculpture ▓▒░ */}
            {canRig && onRig && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  // Warn about high-poly models (Meshy rig limit: 300k faces)
                  const tris = asset.metadata?.triangleCount || 0
                  if (tris > 300000) {
                    void kitConfirm({ title: 'Rig a heavy model?', body: `This model has ${Math.round(tris / 1000)}k triangles; Meshy rigs up to 300k. Remesh first to lower the count, then rig.`, confirm: 'Rig anyway' })
                      .then(ok => { if (ok) onRig(asset.id) })
                    return
                  }
                  onRig(asset.id)
                }}
                className="text-[10px] py-0.5 px-1.5 rounded border transition-colors font-mono text-amber-400/80 border-amber-500/20 hover:text-amber-300 hover:border-amber-500/40 bg-amber-500/5"
                title={`Auto-rig: add Mixamo skeleton (${pricing?.post_rig ?? 0.75} cr). Models >300k faces must be remeshed first.`}
              >
                &#9760; Rig <span className="text-[8px] opacity-60">{pricing?.post_rig ?? 0.75}cr</span>
              </button>
            )}

          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMAGINE TAB — Text-to-image via Gemini, ground textures, gallery
// ═══════════════════════════════════════════════════════════════════════════════

// The picture models and who pays for each: src/lib/picture-providers.ts; the menus: ./PicturePicker.tsx.

interface InFlightImage {
  id: string
  prompt: string
  model: string
  startedAt: number
  error?: string
}

function ImagineTab({ cols, setLightboxUrl, onRequestDelete }: { cols: number; setLightboxUrl: (url: string | null) => void; onRequestDelete: (image: GeneratedImage, placedCount: number) => void }) {
  const [prompt, setPrompt] = useState('')
  const picturePick = usePicturePick()
  // Only a model shown with who pays for it is sent, never the route's unnamed default (Merge Kid, 14 Dec).
  const selectedModel = picturePick.pick.model
  const [inFlight, setInFlight] = useState<InFlightImage[]>([])
  const [error, setError] = useState<string | null>(null)
  const generatedImages = useOasisStore(s => s.generatedImages)
  const addGeneratedImage = useOasisStore(s => s.addGeneratedImage)
  const removeGeneratedImage = useOasisStore(s => s.removeGeneratedImage)
  const addCustomGroundPreset = useOasisStore(s => s.addCustomGroundPreset)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)

  useEffect(() => {
    let cancelled = false

    findMissingLocalGeneratedImageIds(generatedImages, url => localGeneratedImageExists(url, OASIS_BASE))
      .then(missingIds => {
        if (cancelled) return
        for (const id of missingIds) {
          removeGeneratedImage(id)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [generatedImages, removeGeneratedImage])

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || !selectedModel) return
    const flightId = `flight_${Date.now()}`
    const capturedPrompt = prompt.trim()
    const capturedModel = selectedModel
    const wirePrompt = capturedPrompt
    setInFlight(prev => [...prev, { id: flightId, prompt: capturedPrompt, model: capturedModel, startedAt: Date.now() }])
    setPrompt('')
    setError(null)
    try {
      const res = await fetch(`${OASIS_BASE}/api/imagine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: wirePrompt, model: capturedModel }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Request failed' }))
        setInFlight(prev => prev.map(f => f.id === flightId ? { ...f, error: data.error || `Error ${res.status}` } : f))
        return
      }
      const data = await res.json()
      addGeneratedImage({
        id: data.id,
        prompt: data.prompt,
        url: data.url,
        tileUrl: data.tileUrl,
        createdAt: data.createdAt,
      })
      awardXp('GENERATE_IMAGE')
    } catch (e) {
      setInFlight(prev => prev.map(f => f.id === flightId ? { ...f, error: (e as Error).message } : f))
      return
    }
    // Remove from in-flight on success
    setInFlight(prev => prev.filter(f => f.id !== flightId))
  }, [prompt, selectedModel, addGeneratedImage])

  const handleUseAsTile = useCallback((imageId: string) => {
    const image = generatedImages.find(i => i.id === imageId)
    if (!image) return
    const presetId = `custom_${image.id}`
    // Check if already registered
    if (!customGroundPresets.some(p => p.id === presetId)) {
      addCustomGroundPreset({
        id: presetId,
        name: image.prompt.slice(0, 20),
        icon: '\u{1F3A8}',
        color: '#888888',
        assetName: '',
        tileRepeat: 8,
        customTextureUrl: image.tileUrl,
      })
    }
    enterPaintMode(presetId)
  }, [generatedImages, customGroundPresets, addCustomGroundPreset, enterPaintMode])

  return (
    <>
      <div className="space-y-3">
        {/* Prompt input */}
        <div>
          <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1.5">
            <div className="text-[10px] text-pink-400/60 uppercase tracking-widest font-mono">
              Text to Image
            </div>
            <div className="ml-auto">
              <PicturePicker state={picturePick} />
            </div>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleGenerate() }}
              placeholder="Describe what you see..."
              className="flex-1 bg-black/60 border border-pink-500/20 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-pink-500/50 font-mono"
            />
            <KitButton
              variant="primary"
              className="self-end"
              onClick={handleGenerate}
              disabled={!prompt.trim() || !selectedModel}
              title="Generate image"
            >
              {inFlight.length > 0 ? `Imagine (${inFlight.length})` : 'Imagine'}
            </KitButton>
          </div>
          {error && (
            <div className="mt-1 text-[10px] text-red-400 font-mono">{error}</div>
          )}
        </div>

        {/* In-flight generations */}
        {inFlight.length > 0 && (
          <div>
            <div className="text-[10px] text-pink-400/60 uppercase tracking-widest font-mono mb-1.5">
              Generating ({inFlight.length})
            </div>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {inFlight.map(f => (
                <div key={f.id} className="relative rounded-lg overflow-hidden border border-pink-500/20 bg-black/40">
                  <div className="w-full aspect-square flex flex-col items-center justify-center p-2">
                    {f.error ? (
                      <>
                        <div className="text-red-400 text-lg mb-1">{'\u2715'}</div>
                        <div className="text-[9px] text-red-400 font-mono text-center">{f.error}</div>
                        <button
                          onClick={() => setInFlight(prev => prev.filter(x => x.id !== f.id))}
                          className="mt-1 text-[9px] text-gray-400 hover:text-gray-200 font-mono"
                        >dismiss</button>
                      </>
                    ) : (
                      <>
                        <div className="text-2xl mb-2 animate-pulse">{'\u{1F3A8}'}</div>
                        <div className="text-[9px] text-pink-300 font-mono text-center line-clamp-2">{f.prompt}</div>
                        <div className="text-[8px] text-gray-500 font-mono mt-1">
                          {pictureChoiceLabel(f.model)}
                        </div>
                        {/* Pulsing progress bar */}
                        <div className="w-full mt-2 h-1 bg-gray-800 rounded-full overflow-hidden">
                          <div className="h-full bg-gradient-to-r from-pink-500 to-purple-500 animate-pulse rounded-full" style={{ width: `${Math.min(90, ((Date.now() - f.startedAt) / 300))}%` }} />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Gallery — unified AssetCard grid */}
        {generatedImages.length > 0 && (
          <div>
            <div className="text-[10px] text-gray-400 uppercase tracking-widest font-mono mb-1.5">
              Gallery ({generatedImages.length})
            </div>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {[...generatedImages].reverse().map(img => {
                const placedCount = placedCatalogAssets.filter(ca => ca.imageUrl === img.url).length
                const isPlaced = placedCount > 0
                return (
                  <AssetCard
                    key={img.id}
                    id={img.id}
                    name={img.prompt}
                    type="media-image"
                    thumbnailUrl={img.url}
                    mediaUrl={img.url}
                    isInWorld={isPlaced}
                    accentColor="#EC4899"
                    subtitle={new Date(img.createdAt).toLocaleDateString()}
                    onClick={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url }))}
                    onDelete={() => onRequestDelete(img, placedCount)}
                    onDownload={(_, url) => {
                      const a = document.createElement('a')
                      a.href = url
                      a.download = `${img.prompt.slice(0, 30).replace(/[^a-zA-Z0-9 ]/g, '').trim() || 'oasis-image'}.${url.split('.').pop() || 'png'}`
                      a.click()
                    }}
                    onUseAsTile={() => handleUseAsTile(img.id)}
                    onViewFullscreen={() => setLightboxUrl(img.url)}
                    onPlaceWithFrame={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url, frameStyle: 'gilded' }))}
                  />
                )
              })}
            </div>
          </div>
        )}

        {generatedImages.length === 0 && inFlight.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-gray-400">
            <div className="text-3xl mb-2">{'\u{1F3A8}'}</div>
            <div className="text-xs">No images generated yet</div>
            <div className="text-[10px] mt-1 text-gray-500">Type a prompt and hit Imagine</div>
          </div>
        )}

        {/* Custom ground textures summary */}
        {customGroundPresets.length > 0 && (
          <div className="border-t border-gray-700/30 pt-2">
            <div className="text-[10px] text-emerald-400/60 uppercase tracking-widest font-mono mb-1">
              Custom Tile Textures ({customGroundPresets.length})
            </div>
            <div className="text-[9px] text-gray-500 font-mono">
              Available in World tab {'\u2192'} Ground palette
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MEDIA TAB — Upload, browse, manage all media (images, videos, audio)
// ░▒▓ Sub-tabs: Generate (Imagine), Images, Videos, Audio ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

interface MediaItem {
  name: string; url: string; type: 'image' | 'video' | 'audio'; size: number; createdAt: string
}

function MediaLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[var(--z-dialog)] bg-black/90 flex items-center justify-center cursor-pointer"
      onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="fullscreen" className="max-w-[90vw] max-h-[90vh] rounded-lg shadow-2xl"
        onClick={e => e.stopPropagation()} />
      <button className="absolute top-4 right-4 text-white/60 hover:text-white text-3xl cursor-pointer"
        onClick={onClose}>&times;</button>
    </div>
  )
}

function MediaTab({ cols, onRequestDelete }: { cols: number; onRequestDelete: (target: { url: string; name: string; placedCount: number }, onConfirm: () => Promise<void>) => void }) {
  // Generation is the spell book's job (owner, 2026-11-19 at 16:49): Media is the gallery and the uploads.
  // What the spells made sits under "Made by spells"; making more opens the spell book.
  const [subTab, setSubTab] = useState<'generated' | 'image' | 'video' | 'audio'>('generated')
  const generatedImages = useOasisStore(s => s.generatedImages)
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const behaviors = useOasisStore(s => s.behaviors)
  const addCustomGroundPreset = useOasisStore(s => s.addCustomGroundPreset)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)
  const removeGeneratedImage = useOasisStore(s => s.removeGeneratedImage)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Fetch media list
  const fetchMedia = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/media/list')
      if (res.ok) {
        const { items } = await res.json()
        setMediaItems(items)
      }
    } catch {}
    setLoading(false)
  }, [])

  useEffect(() => { fetchMedia() }, [fetchMedia])

  // Upload handler
  const handleUpload = useCallback(async (files: FileList | null) => {
    if (!files) return
    const refused = await uploadToLibrary(Array.from(files), useOasisStore.getState().activeWorldId)
    if (refused.length) showNotice(refused.join('\n'), 'warn', { sticky: true })
    fetchMedia() // Refresh list
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [fetchMedia])

  // Delete handler
  const handleDelete = useCallback(async (url: string) => {
    const failed = await deleteFromLibrary(url, mediaItems.find(m => m.url === url)?.name || 'It')
    if (failed.length) showNotice(failed[0], 'warn', { sticky: true })
    fetchMedia()
  }, [fetchMedia, mediaItems])

  // Use-as-tile handler for uploaded images
  const handleUseAsTile = useCallback((imageUrl: string) => {
    const presetId = `custom_media_${imageUrl.replace(/[^a-zA-Z0-9]/g, '_').slice(-30)}`
    if (!customGroundPresets.some(p => p.id === presetId)) {
      const name = mediaItems.find(m => m.url === imageUrl)?.name || 'media tile'
      addCustomGroundPreset({
        id: presetId,
        name: name.slice(0, 20),
        icon: '\u{1F3A8}',
        color: '#888888',
        assetName: '',
        tileRepeat: 8,
        customTextureUrl: imageUrl,
      })
    }
    enterPaintMode(presetId)
  }, [mediaItems, customGroundPresets, addCustomGroundPreset, enterPaintMode])

  // Count placed instances — check all media URL fields
  const countPlaced = useCallback((url: string) => {
    let count = placedCatalogAssets.filter(a =>
      a.imageUrl === url || a.videoUrl === url || a.audioUrl === url
    ).length
    // Also check behaviors (audio attached via behavior system)
    for (const b of Object.values(behaviors)) {
      if (b && b.audioUrl === url) count++
    }
    return count
  }, [placedCatalogAssets, behaviors])

  const filtered = mediaItems.filter(m => subTab === 'generated' ? false : m.type === subTab)
  const formatSize = (bytes: number) => bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${(bytes / 1024).toFixed(0)}KB`

  const subTabs = [
    { key: 'generated' as const, label: 'Made by spells', icon: '\u{2728}' },
    { key: 'image' as const, label: 'Images', icon: '\u{1F5BC}' },
    { key: 'video' as const, label: 'Videos', icon: '\u{1F3AC}' },
    { key: 'audio' as const, label: 'Audio', icon: '\u{1F3B5}' },
  ]

  return (
    <div className="space-y-3">
      {/* Sub-tab pills */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <CatalogCategories
            items={subTabs.map(t => ({ id: t.key, label: `${t.icon} ${t.label}`, count: t.key === 'generated' ? generatedImages.length : mediaItems.filter(m => m.type === t.key).length }))}
            active={subTab}
            onChange={id => setSubTab(id as typeof subTab)}
          />
        </div>
        {/* Upload button */}
        <KitButton className="shrink-0" onClick={() => fileInputRef.current?.click()} title="Upload pictures, videos or sounds from this computer">+ Upload</KitButton>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*"
            multiple
            onChange={e => handleUpload(e.target.files)}
            className="hidden"
          />
      </div>

      {/* Made by spells: the pictures the spell book generated. Making more is the spell book's job. */}
      {subTab === 'generated' && (
        <>
          <KitButton variant="primary" className="w-full" data-ui-sound="off" onClick={() => window.dispatchEvent(new CustomEvent('oasis:open-spelltab', { detail: { spellId: 'text-to-pic' } }))} title="Opens the spell book's picture spell">
            ✨ Make a picture with a spell
          </KitButton>
          {generatedImages.length === 0 ? (
            <div className="py-6 text-center text-[11px] opacity-75">Nothing made yet. Pictures you make with spells appear here.</div>
          ) : (
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {[...generatedImages].reverse().map(img => {
                const placedCount = placedCatalogAssets.filter(ca => ca.imageUrl === img.url).length
                return (
                  <AssetCard
                    key={img.id}
                    id={img.id}
                    name={img.prompt}
                    type="media-image"
                    thumbnailUrl={img.url}
                    mediaUrl={img.url}
                    isInWorld={placedCount > 0}
                    accentColor="#EC4899"
                    subtitle={new Date(img.createdAt).toLocaleDateString()}
                    onClick={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url }))}
                    onDelete={() => onRequestDelete({ url: img.url, name: img.prompt.slice(0, 30) || 'generated image', placedCount }, async () => { removeGeneratedImage(img.id) })}
                    onViewFullscreen={() => setLightboxUrl(img.url)}
                    onPlaceWithFrame={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url, frameStyle: 'gilded' }))}
                  />
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Media browser */}
      {subTab !== 'generated' && (
        <>
          {loading && <div className="text-[10px] text-gray-500 text-center py-4">Loading...</div>}

          {!loading && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-gray-400">
              <div className="text-3xl mb-2">{subTabs.find(t => t.key === subTab)?.icon}</div>
              <div className="text-xs">No {subTab} files uploaded</div>
              <div className="text-[10px] mt-1 text-gray-500">Drag & drop or use Upload button</div>
            </div>
          )}

          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {filtered.map(item => {
              const placedCount = countPlaced(item.url)
              const mediaType = item.type === 'image' ? 'media-image' as const
                : item.type === 'video' ? 'media-video' as const
                : 'media-audio' as const
              return (
                <AssetCard
                  key={item.url}
                  id={item.url}
                  name={item.name}
                  type={mediaType}
                  thumbnailUrl={item.type === 'image' ? item.url : undefined}
                  mediaUrl={item.url}
                  isInWorld={placedCount > 0}
                  accentColor="#EC4899"
                  subtitle={formatSize(item.size)}
                  onClick={() => {
                    if (item.type === 'image') {
                      // Click = placement mode (NOT lightbox)
                      enterPlacementMode(buildImagePlacementPending({ name: item.name, imageUrl: item.url }))
                    } else if (item.type === 'video') {
                      // Click on video = placement mode
                      enterPlacementMode(buildVideoPlacementPending({ name: item.name, videoUrl: item.url }))
                    } else if (item.type === 'audio') {
                      enterPlacementMode(buildAudioPlacementPending({
                        name: item.name.replace(/\.[^.]+$/, '') || 'Loudspeaker',
                        audioUrl: item.url,
                      }))
                    }
                  }}
                  onDelete={() => {
                    onRequestDelete(
                      { url: item.url, name: item.name, placedCount },
                      async () => { await handleDelete(item.url) }
                    )
                  }}
                  onDownload={item.type === 'image' ? (_, url) => {
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `${item.name}`
                    a.click()
                  } : undefined}
                  onUseAsTile={item.type === 'image' ? () => handleUseAsTile(item.url) : undefined}
                  onViewFullscreen={item.type === 'image' ? () => setLightboxUrl(item.url) : undefined}
                  onPlaceWithFrame={item.type === 'image' ? () => enterPlacementMode(buildImagePlacementPending({ name: item.name, imageUrl: item.url, frameStyle: 'gilded' })) : undefined}
                  badges={placedCount > 0 ? (
                    <span className="text-[8px] text-sky-400 font-mono">{placedCount} placed</span>
                  ) : undefined}
                />
              )
            })}
          </div>
        </>
      )}

      {/* Delete confirmation modal — portaled to escape overflow:hidden */}

      {/* Image lightbox — portaled to escape overflow:hidden */}
      {lightboxUrl && typeof document !== 'undefined' && createPortal(
        <MediaLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />,
        document.body
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// WIZARD CONSOLE — Main popup component
// ═══════════════════════════════════════════════════════════════════════════════

// Note: settings has been moved to the global Config menu
// (src/components/forge/config/ConfigMenu.tsx). Do not re-add 'settings' here.
/** The console's inner controls across all 4 kit looks (Forged, Terminal, Parchment, Glass): fields, hand-made buttons,
 *  labels and visible keyboard focus (one scoped rule set, so each tab keeps its markup and layout). */
const WIZARD_INNER_CSS = `
[data-menu-portal="wizard-console"][data-kit-style="forged"] input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]):not(.kit-field input), [data-menu-portal="wizard-console"][data-kit-style="forged"] select:not(.kit-field select), [data-menu-portal="wizard-console"][data-kit-style="forged"] textarea:not(.kit-field textarea) { background: #0e0d10 !important; border: 1px solid #6b4a1e !important; border-radius: 3px !important; color: #efe6d2 !important; outline: 0; }
[data-menu-portal="wizard-console"][data-kit-style="forged"] input:focus:not([type="range"]):not(.kit-field input), [data-menu-portal="wizard-console"][data-kit-style="forged"] select:focus:not(.kit-field select), [data-menu-portal="wizard-console"][data-kit-style="forged"] textarea:focus:not(.kit-field textarea) { border-color: #ecc978 !important; box-shadow: 0 0 0 2px rgba(236, 201, 120, 0.34) !important; }
[data-menu-portal="wizard-console"][data-kit-style="forged"] input[type="range"]:not(.kit-slider input) { accent-color: #ecc978; }
[data-menu-portal="wizard-console"][data-kit-style="forged"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]) { border: 1px solid #6b4a1e; border-radius: 3px; background: linear-gradient(180deg, #2b2a2e 0%, #17161a 55%, #0e0d10 100%); color: #e9cf8f; }
[data-menu-portal="wizard-console"][data-kit-style="forged"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]):hover { border-color: #b98a3a; color: #fff3cf; filter: brightness(1.15); }
[data-menu-portal="wizard-console"][data-kit-style="forged"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"])[aria-pressed="true"] { border-color: #ecc978; background: linear-gradient(180deg, #4a3a1c 0%, #2a1f0e 60%, #1a1309 100%); color: #fff3cf; box-shadow: inset 0 1px 0 rgba(255,236,190,0.3), 0 0 10px rgba(236,201,120,0.35); }
[data-menu-portal="wizard-console"][data-kit-style="forged"] button:focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }

/* ── Terminal ─────────────────────────────────────────────────────────────────────────────── */
[data-menu-portal="wizard-console"][data-kit-style="terminal"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]):not(.kit-field input), select:not(.kit-field select), textarea:not(.kit-field textarea)) {
  background: #030805 !important;
  border: 1px solid #22c55e !important;
  border-radius: 0 !important;
  color: #dcfce7 !important;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace !important;
  outline: 0;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea)::placeholder { color: rgba(134, 239, 172, 0.56) !important; }
[data-menu-portal="wizard-console"][data-kit-style="terminal"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea):is(:focus, :focus-visible) {
  border-color: #fbbf24 !important;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.36) !important;
  outline: none;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] input[type="range"]:not(.kit-slider input) { accent-color: #4ade80; }
[data-menu-portal="wizard-console"][data-kit-style="terminal"] button:focus-visible { outline-color: #fbbf24; }
[data-menu-portal="wizard-console"][data-kit-style="terminal"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]) {
  border: 1px solid rgba(34, 197, 94, 0.65);
  border-radius: 0;
  background: #07140c;
  color: #b8f8c8;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]):hover {
  border-color: #86efac;
  background: #0e2617;
  color: #dcfce7;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"])[aria-pressed="true"] {
  border-color: #86efac;
  background: #22c55e;
  color: #041108;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] :is([class*="bg-black/"], [class*="bg-gray-900"], [class*="bg-slate-900"]) {
  background: rgba(5, 11, 7, 0.85) !important;
  border-color: rgba(34, 197, 94, 0.36) !important;
}

/* ── Parchment ────────────────────────────────────────────────────────────────────────────── */
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]):not(.kit-field input), select:not(.kit-field select), textarea:not(.kit-field textarea)) {
  background: #fbf4e3 !important;
  border: 1px solid rgba(110, 74, 34, 0.56) !important;
  border-radius: 5px !important;
  color: #241608 !important;
  caret-color: #241608 !important;
  outline: 0;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea)::placeholder { color: #6e5232 !important; }
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea):is(:focus, :focus-visible) {
  border-color: #9a3412 !important;
  box-shadow: 0 0 0 2px rgba(154, 52, 18, 0.34) !important;
  outline: none;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] input[type="range"]:not(.kit-slider input) { accent-color: #9a3412; }
[data-menu-portal="wizard-console"][data-kit-style="parchment"] button:focus-visible { outline-color: #9a3412; }
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="bg-black/"], [class*="bg-gray-900"], [class*="bg-gray-800"], [class*="bg-slate-900"], [class*="bg-slate-800"], [class*="bg-white/"]) {
  background: rgba(110, 74, 34, 0.09) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([style*="rgba(20, 20, 20"], [style*="rgba(15, 15, 15"]) {
  background: rgba(246, 238, 218, 0.92) !important;
  border-color: rgba(110, 74, 34, 0.42) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([style*="rgb(34, 197, 94)"], [style*="#22C55E"]) {
  color: #065f46 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="border-gray-"], [class*="border-slate-"], [class*="border-white/"]) {
  border-color: rgba(110, 74, 34, 0.34) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-white"], [class*="text-gray-100"], [class*="text-gray-200"], [class*="text-gray-300"], [class*="text-slate-100"], [class*="text-slate-200"], [class*="text-slate-300"]):not(.kit-btn):not([class*="bg-gradient-"]) {
  color: #241608 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-gray-400"], [class*="text-gray-500"], [class*="text-slate-400"], [class*="text-slate-500"], [class*="text-white/4"], [class*="text-white/5"], [class*="text-white/6"], [class*="text-white/7"]) {
  color: #4a3216 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-amber-"], [class*="text-yellow-"], [class*="text-orange-"]) {
  color: #7c2d12 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-blue-"], [class*="text-sky-"], [class*="text-cyan-"]) {
  color: #1e3a8a !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-emerald-"], [class*="text-green-"]) {
  color: #065f46 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-purple-"], [class*="text-violet-"], [class*="text-fuchsia-"], [class*="text-pink-"]) {
  color: #581c87 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is([class*="text-red-"], [class*="text-rose-"]) {
  color: #9f1239 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]) {
  border: 1px solid rgba(110, 74, 34, 0.56) !important;
  border-radius: 5px;
  background: #f2e5c6 !important;
  color: #241608 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]):hover {
  border-color: #9a3412 !important;
  background: #faf1db !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"])[aria-pressed="true"] {
  border-color: #7c2d12 !important;
  background: rgba(154, 52, 18, 0.18) !important;
  color: #451a03 !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] :is(button, label)[class*="border-amber-"], [data-menu-portal="wizard-console"][data-kit-style="parchment"] :is(button, label)[class*="border-blue-"] {
  border-color: rgba(110, 74, 34, 0.55) !important;
  background: rgba(242, 229, 198, 0.85) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] .grid-cols-3 .kit-btn {
  padding-left: 2px !important;
  padding-right: 2px !important;
  font-size: 8.5px !important;
  letter-spacing: 0 !important;
  line-height: 1.15 !important;
  white-space: normal !important;
}
[data-menu-portal="wizard-console"][data-kit-style="parchment"] .kit-tile-label {
  font-size: 10.5px !important;
  letter-spacing: 0.02em !important;
}
[data-menu-portal="wizard-console"][data-kit-style="terminal"] .grid-cols-3 .kit-btn {
  padding-left: 4px !important;
  padding-right: 4px !important;
  font-size: 10px !important;
  letter-spacing: 0.01em !important;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] .grid-cols-3 .kit-btn {
  padding-left: 4px !important;
  padding-right: 4px !important;
  font-size: 10px !important;
  letter-spacing: 0.01em !important;
}

/* ── Glass ────────────────────────────────────────────────────────────────────────────────── */
[data-menu-portal="wizard-console"][data-kit-style="glass"] {
  background: rgba(12, 20, 32, 0.88) !important;
  backdrop-filter: blur(14px) !important;
  -webkit-backdrop-filter: blur(14px) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]):not(.kit-field input), select:not(.kit-field select), textarea:not(.kit-field textarea)) {
  background: rgba(8, 15, 26, 0.82) !important;
  border: 1px solid rgba(165, 220, 255, 0.38) !important;
  border-radius: 6px !important;
  color: #eef7ff !important;
  outline: 0;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea)::placeholder { color: rgba(200, 228, 250, 0.55) !important; }
[data-menu-portal="wizard-console"][data-kit-style="glass"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="color"]):not([type="file"]), select, textarea):is(:focus, :focus-visible) {
  border-color: rgba(143, 211, 255, 0.92) !important;
  box-shadow: 0 0 0 2px rgba(143, 211, 255, 0.36) !important;
  outline: none;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] input[type="range"]:not(.kit-slider input) { accent-color: #8fd3ff; }
[data-menu-portal="wizard-console"][data-kit-style="glass"] button:focus-visible { outline-color: #8fd3ff; }
[data-menu-portal="wizard-console"][data-kit-style="glass"] :is([class*="text-gray-400"], [class*="text-gray-500"], [class*="text-slate-400"]) {
  color: rgba(218, 236, 252, 0.86) !important;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]) {
  border: 1px solid rgba(165, 220, 255, 0.34);
  border-radius: 6px;
  background: rgba(18, 30, 46, 0.76);
  color: #eef7ff;
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"]):hover {
  border-color: rgba(165, 220, 255, 0.65);
  background: rgba(28, 46, 70, 0.86);
}
[data-menu-portal="wizard-console"][data-kit-style="glass"] button:not(.kit-btn):not(.kit-chip):not(.kit-tab):not(.kit-close):not(.kit-tile):not(.kit-pick):not(.kit-toggle):not([class*="text-red-"]):not([class*="absolute"]):not([class*="w-full"])[aria-pressed="true"] {
  border-color: rgba(143, 211, 255, 0.85);
  background: rgba(56, 132, 196, 0.34);
  color: #f5fbff;
}
`

export type WizardMode = 'conjure' | 'craft' | 'world' | 'assets' | 'placed' | 'agents' | 'media' | 'music' | 'video'
type WizardAssetSubTab = 'catalog' | 'portals' | 'spatial' | 'conjured' | 'crafted' | 'images'

const WIZARD_ASSET_SUBTABS = new Set<WizardAssetSubTab>(['catalog', 'portals', 'spatial', 'conjured', 'crafted', 'images'])

function isWizardAssetSubTab(value: unknown): value is WizardAssetSubTab {
  return typeof value === 'string' && WIZARD_ASSET_SUBTABS.has(value as WizardAssetSubTab)
}

interface WizardConsoleProps {
  isOpen: boolean
  onClose: () => void
  variant?: 'local' | 'hosted'
  /** Optional initial tab; if set while isOpen flips true, WizCon opens on that tab. */
  initialTab?: WizardMode
}

const WIZARD_TABS = [
  { key: 'conjure', label: 'Conjure', icon: '✨', color: 'orange', title: 'Text-to-3D conjuring' },
  { key: 'craft', label: 'Craft', icon: '⚒️', color: 'blue', title: 'LLM procedural geometry' },
  { key: 'world', label: 'Environment', icon: '🌄', color: 'emerald', title: 'Lights, Background, Ground, Elevation' },
  { key: 'assets', label: 'Assets', icon: '📦', color: 'yellow', title: 'Pre-made 3D asset catalog' },
  { key: 'placed', label: 'Placed', icon: '📍', color: 'cyan', title: 'All objects placed in this world' },
  { key: 'agents', label: 'Agents', icon: '💻', color: 'purple', title: '3D agent windows in this world' },
  { key: 'media', label: 'Media', icon: '🎬', color: 'pink', title: 'Images, videos, audio — upload & manage' },
  { key: 'music', label: 'Music', icon: '🎵', color: 'violet', title: 'Text-to-music generation' },
  { key: 'video', label: 'Video', icon: '🎞️', color: 'rose', title: 'Text-to-video generation' },
] as const satisfies ReadonlyArray<{
  key: WizardMode
  label: string
  icon: string
  color: 'orange' | 'blue' | 'emerald' | 'yellow' | 'cyan' | 'purple' | 'pink' | 'violet' | 'rose'
  title: string
}>

// Music and Video are generation: the spell book's job (owner, 2026-11-19 at 16:49), so they left the console.
const WIZARD_TAB_ORDER: WizardMode[] = ['world', 'assets', 'media', 'agents', 'craft', 'conjure', 'placed']
const WIZARD_TAB_LABEL_OVERRIDES: Partial<Record<WizardMode, string>> = {
  agents: '3D Agents',
  craft: 'Crafting',
  conjure: 'Conjuring',
}
const ORDERED_WIZARD_TABS = WIZARD_TAB_ORDER
  .map(key => WIZARD_TABS.find(tab => tab.key === key))
  .filter((tab): tab is NonNullable<typeof tab> => Boolean(tab))
  .map(tab => ({ ...tab, label: WIZARD_TAB_LABEL_OVERRIDES[tab.key] || tab.label }))

const HOSTED_WIZARD_MODES = new Set<WizardMode>(['world', 'assets', 'placed'])
const ADMIN_WIZARD_MODES = new Set<WizardMode>(['media', 'music', 'video', 'agents', 'craft', 'conjure'])

export function WizardConsole({ isOpen, onClose, variant = 'local', initialTab }: WizardConsoleProps) {
  const castSpell = (spellId: SpellId) => {
    onClose()
    window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId } }))
  }
  useUILayer('wizard-console', isOpen)
  const capabilities = useOasisCapabilities()
  const hostedVariant = variant === 'hosted'
  const canUseAdminTabs = !hostedVariant || capabilities.canUseFullWizard || capabilities.canUseAdminPanels
  // ─═̷─ Position & size state — persisted to localStorage ─═̷─
  const [position, setPosition] = useState(() => {
    if (typeof window === 'undefined') return { x: 60, y: 80 }
    try {
      const saved = localStorage.getItem('oasis-wizard-pos')
      return saved ? JSON.parse(saved) : { x: 60, y: 80 }
    } catch { return { x: 60, y: 80 } }
  })
  const [size, setSize] = useState(() => {
    if (typeof window === 'undefined') return { width: 400, height: 560 }
    try {
      const saved = localStorage.getItem('oasis-wizard-size')
      return saved ? JSON.parse(saved) : { width: 400, height: 560 }
    } catch { return { width: 400, height: 560 } }
  })
  const [isDragging, setIsDragging] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const dragStart = useRef({ x: 0, y: 0 })
  const resizeStart = useRef({ width: 0, height: 0, x: 0, y: 0 })
  // ░▒▓ Adaptive tabs — measure overflow, downgrade to icon-only when needed ▓▒░
  const tabStripRef = useRef<HTMLDivElement>(null)
  const [showTabLabels, setShowTabLabels] = useState(size.width >= 720)

  // ░▒▓ Persist window geometry to localStorage on drag/resize end ▓▒░
  useEffect(() => {
    if (!isDragging && !isResizing) {
      localStorage.setItem('oasis-wizard-pos', JSON.stringify(position))
      localStorage.setItem('oasis-wizard-size', JSON.stringify(size))
    }
  }, [isDragging, isResizing, position, size])

  // ░▒▓ Tab label overflow detection — try labels at wide sizes, downgrade if overflow ▓▒░
  useEffect(() => { setShowTabLabels(size.width >= 720) }, [size.width])
  useEffect(() => {
    const el = tabStripRef.current
    if (!el || !showTabLabels) return
    // After render with labels: if content overflows, switch to icons only
    requestAnimationFrame(() => {
      if (el.scrollWidth > el.clientWidth + 4) setShowTabLabels(false)
    })
  }, [showTabLabels, size.width])

  // ─═̷─ Wizard state ─═̷─
  const [mode, setMode] = useState<WizardMode>(initialTab || 'world')
  useEffect(() => {
    if (initialTab && isOpen) setMode(initialTab)
  }, [initialTab, isOpen])
  useEffect(() => {
    if (!isOpen) return
    if (mode !== 'conjure' && mode !== 'assets' && mode !== 'placed') return
    window.dispatchEvent(new Event('oasis:load-conjure-registry'))
  }, [isOpen, mode])
  const visibleTabs = ORDERED_WIZARD_TABS.filter(tab => {
    if (canUseAdminTabs) return true
    return HOSTED_WIZARD_MODES.has(tab.key) && !ADMIN_WIZARD_MODES.has(tab.key)
  })
  const [provider, setProvider] = useState<ProviderName>('meshy')
  const [tier, setTier] = useState(PROVIDERS[0].tiers[0].id)  // Default: textured (refine)
  const [prompt, setPrompt] = useState('')
  const [isCasting, setIsCasting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!visibleTabs.some(tab => tab.key === mode)) setMode('world')
  }, [mode, visibleTabs])
  // ░▒▓ Character pipeline — A-pose mode for riggable output ▓▒░
  const [characterMode, setCharacterMode] = useState(false)
  const [imageUrl, setImageUrl] = useState('')
  const [imagePreview, setImagePreview] = useState<string | null>(null) // thumbnail for dropped files
  const imageFileRef = useRef<HTMLInputElement>(null)

  // ░▒▓ Collapsible conjure sections — Text-to-3D vs Image-to-3D ▓▒░
  type ConjureSection = 'text' | 'image'
  const [conjureExpanded, setConjureExpanded] = useState<ConjureSection>('text')

  // ░▒▓ Image-to-3D section has its own provider/tier/char state ▓▒░
  const [imgProvider, setImgProvider] = useState<ProviderName>('tripo')
  const [imgTier, setImgTier] = useState(PROVIDERS.find(p => p.name === 'tripo')?.tiers[3]?.id || 'premium')  // Default: v3.1
  const [imgCharacterMode, setImgCharacterMode] = useState(false)
  const [imgPrompt, setImgPrompt] = useState('')  // optional prompt hint for image-to-3D

  // ░▒▓ Auto-pipeline — chain rig after conjure completes ▓▒░
  // (Auto-animate removed: library animations handle all dance moves locally)
  const [autoRig, setAutoRig] = useState(false)
  // Same for image section
  const [imgAutoRig, setImgAutoRig] = useState(false)

  // ░▒▓ Grid column counts — per-tab, localStorage-persisted ▓▒░
  const [colsCatalog, setColsCatalog] = useState(() => readCols('catalog', 3))
  const [colsCrafted, setColsCrafted] = useState(() => readCols('crafted', 3))
  const [colsConjured, setColsConjured] = useState(() => readCols('conjured', 3))
  const [colsMedia, setColsMedia] = useState(() => readCols('media', 3))
  const updateCols = (key: string, v: number, setter: (v: number) => void) => {
    setter(v); try { localStorage.setItem(`oasis-wizard-cols-${key}`, String(v)) } catch {}
  }

  // ░▒▓ Convert dropped/selected image file to base64 data URI ▓▒░
  const handleImageFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUri = reader.result as string
      setImageUrl(dataUri)
      setImagePreview(dataUri)
    }
    reader.readAsDataURL(file)
  }, [])

  // ─═̷─ Conjuration engine ─═̷─
  const { conjuredAssets, startConjure, processAsset, deleteAsset, activeCount } = useConjure()
  const updateConjuredAsset = useOasisStore(s => s.updateConjuredAsset)

  // ░▒▓ Rename — PATCH to server + update local store ▓▒░
  const renameAsset = useCallback(async (id: string, displayName: string) => {
    try {
      const res = await fetch(`${OASIS_BASE}/api/conjure/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName }),
      })
      if (res.ok) {
        updateConjuredAsset(id, { displayName })
      }
    } catch (err) {
      console.error('[Forge] Rename failed:', err)
    }
  }, [updateConjuredAsset])

  // ─═̷─ Craft engine ─═̷─
  const craftedScenes = useOasisStore(s => s.craftedScenes)
  const addCraftedScene = useOasisStore(s => s.addCraftedScene)
  const updateCraftedScene = useOasisStore(s => s.updateCraftedScene)
  const removeCraftedScene = useOasisStore(s => s.removeCraftedScene)
  const sceneLibrary = useOasisStore(s => s.sceneLibrary)
  const deleteFromLibrary = useOasisStore(s => s.deleteFromLibrary)
  const [activeCrafts, setActiveCrafts] = useState(0)


  // ─═̷─ Texture paint entrypoints ─═̷─
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)
  const exitPaintMode = useOasisStore(s => s.exitPaintMode)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const terrainBrushRadius = useOasisStore(s => s.terrainBrushRadius)
  const terrainBrushIntensity = useOasisStore(s => s.terrainBrushIntensity)
  const terrainBrushDirection = useOasisStore(s => s.terrainBrushDirection)
  const setTerrainBrushPanelOpen = useOasisStore(s => s.setTerrainBrushPanelOpen)
  const setTerrainBrushMode = useOasisStore(s => s.setTerrainBrushMode)

  // ─═̷─ World sky ─═̷─
  const worldSkyBackground = useOasisStore(s => s.worldSkyBackground)
  const setWorldSkyBackground = useOasisStore(s => s.setWorldSkyBackground)
  // ─═̷─ World lights ─═̷─
  const worldLights = useOasisStore(s => s.worldLights)
  const addWorldLight = useOasisStore(s => s.addWorldLight)
  const updateWorldLight = useOasisStore(s => s.updateWorldLight)
  const removeWorldLight = useOasisStore(s => s.removeWorldLight)

  // ─═̷─ Sky background (from SettingsContext) ─═̷─
  const { settings, updateSetting } = useContext(SettingsContext)

  // ─═̷─ Iterative craft state ─═̷─
  const [craftHistory, setCraftHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])

  // ─═̷─ World management ─═̷─
  const exportCurrentWorld = useOasisStore(s => s.exportCurrentWorld)
  const importWorldFromJson = useOasisStore(s => s.importWorldFromJson)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const [deleteConfirm, setDeleteConfirm] = useState<ConfirmDeleteState | null>(null)

  const requestPermanentDelete = useCallback((options: {
    itemName: string
    placedCount?: number
    worldCount?: number
    usageUrl?: string
    onConfirm: () => void | Promise<void>
  }) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setDeleteConfirm({
      requestId,
      itemName: options.itemName,
      placedCount: options.placedCount,
      worldCount: options.worldCount,
      loadingUsage: !!options.usageUrl,
      onConfirm: async () => {
        await options.onConfirm()
        setDeleteConfirm(null)
      },
    })

    if (!options.usageUrl) return

    fetch(options.usageUrl)
      .then(r => r.json())
      .then((usage: { totalCount: number; worldCount: number }) => {
        setDeleteConfirm(prev => prev?.requestId === requestId
          ? { ...prev, placedCount: usage.totalCount, worldCount: usage.worldCount, loadingUsage: false }
          : prev)
      })
      .catch(() => {
        setDeleteConfirm(prev => prev?.requestId === requestId
          ? { ...prev, loadingUsage: false }
          : prev)
      })
  }, [])

  // ─═̷─ Transform controls ─═̷─
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const selectObject = useOasisStore(s => s.selectObject)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const transforms = useOasisStore(s => s.transforms)

  // ─═̷─ Catalog + placement state ─═̷─
  const worldConjuredAssetIds = useOasisStore(s => s.worldConjuredAssetIds)
  const removeConjuredAssetFromWorld = useOasisStore(s => s.removeConjuredAssetFromWorld)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const portalGates = useOasisStore(s => s.portalGates)
  const removePortalGate = useOasisStore(s => s.removePortalGate)
  const functionalObjects = useOasisStore(s => s.spatialWebObjects)
  const spatialWebObjects = useMemo(() => functionalObjects.filter(object => !isFixedStudioBoard(object)), [functionalObjects])
  const removeSpatialWebObject = useOasisStore(s => s.removeSpatialWebObject)
  const removeCatalogAsset = useOasisStore(s => s.removeCatalogAsset)
  const placedAgentWindows = useOasisStore(s => s.placedAgentWindows)
  const removeAgentWindow = useOasisStore(s => s.removeAgentWindow)
  const focusAgentWindow = useOasisStore(s => s.focusAgentWindow)
  const paintStrokes = useOasisStore(s => s.paintStrokes)
  const removePaintStroke = useOasisStore(s => s.removePaintStroke)
  const playPaintStroke = useOasisStore(s => s.playPaintStroke)
  const updatePaintStroke = useOasisStore(s => s.updatePaintStroke)
  const text3dObjects = useOasisStore(s => s.text3dObjects)
  const removeText3dObject = useOasisStore(s => s.removeText3dObject)
  const generatedImages = useOasisStore(s => s.generatedImages)
  const removeGeneratedImage = useOasisStore(s => s.removeGeneratedImage)
  const addCustomGroundPreset = useOasisStore(s => s.addCustomGroundPreset)
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const [assetCategory, setAssetCategory] = useState<string>('all')
  const [assetSubTab, setAssetSubTab] = useState<WizardAssetSubTab>('catalog')
  const [portalTargetWorldId, setPortalTargetWorldId] = useState('')
  const [portalActionPreset, setPortalActionPreset] = useState<PortalActionPreset>('load_world')
  const [portalExternalUrl, setPortalExternalUrl] = useState(CONJURE_PORTAL_URL)
  const [portalLockedMessage, setPortalLockedMessage] = useState('This portal is not open yet.')
  const [previewAsset, setPreviewAsset] = useState<AssetDefinition | null>(null)
  const [previewConjured, setPreviewConjured] = useState<ConjuredAsset | null>(null)
  const [previewCrafted, setPreviewCrafted] = useState<CraftedScene | null>(null)
  const [assetsLightboxUrl, setAssetsLightboxUrl] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const savedScrollTop = useRef(0)

  useEffect(() => {
    const onOpenWizardAssetsTab = (event: Event) => {
      const detail = (event as CustomEvent<{ assetSubTab?: unknown; subTab?: unknown }>).detail
      const candidate = detail?.assetSubTab ?? detail?.subTab
      if (!isWizardAssetSubTab(candidate)) return
      setMode('assets')
      setAssetSubTab(candidate)
    }
    window.addEventListener('oasis:open-wizard-assets-tab', onOpenWizardAssetsTab as EventListener)
    return () => window.removeEventListener('oasis:open-wizard-assets-tab', onOpenWizardAssetsTab as EventListener)
  }, [])

  // ░▒▓ Catch orphan crafted scenes without thumbnails on mount ▓▒░
  useCraftedThumbnailGenerator()
  const portalThumbVersion = usePortalThumbnailGenerator()

  // ░▒▓ Catalog thumbnail generator — manual trigger for 100+ GLB renders ▓▒░
  // Docked on the right like the agent panel; the 3D view's centre moves into what is left (lib/forge/wizard-dock.ts).
  useWizardDockVersion()
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1600 : window.innerWidth))
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    setWizardDockOpen(isOpen)
    return () => setWizardDockOpen(false)
  }, [isOpen])
  const catalogThumbGen = useCatalogThumbnailGenerator()
  void catalogThumbGen
  // First sight of the catalog: any model with no picture on disk gets one rendered, the category in view first.
  useEffect(() => {
    if (!isOpen || mode !== 'assets' || assetSubTab !== 'catalog') return
    requestCatalogThumbnails(MODEL_CATALOG.filter(a => assetCategory === 'all' || a.category === assetCategory).map(a => a.id))
  }, [isOpen, mode, assetSubTab, assetCategory])
  // Conjured, Crafted and Images left the catalog; an old link to them lands on the catalog.
  useEffect(() => {
    if (assetSubTab === 'conjured' || assetSubTab === 'crafted' || assetSubTab === 'images') setAssetSubTab('catalog')
  }, [assetSubTab])

  // ░▒▓ Clear preview + exit paint mode when switching tabs ▓▒░
  useEffect(() => {
    setPreviewAsset(null)
    setPreviewConjured(null)
    setPreviewCrafted(null)
    if (mode !== 'world') exitPaintMode()
  }, [mode, exitPaintMode])

  // ─═̷─ Model selector (craft + voice) ─═̷─
  const craftModel = useOasisStore(s => s.craftModel)
  const setCraftModel = useOasisStore(s => s.setCraftModel)

  // ─═̷─ VFX settings + preview ─═̷─
  const conjureVfxType = useOasisStore(s => s.conjureVfxType)
  const setConjureVfxType = useOasisStore(s => s.setConjureVfxType)
  const placementVfxType = useOasisStore(s => s.placementVfxType)
  const setPlacementVfxType = useOasisStore(s => s.setPlacementVfxType)
  const placementVfxDuration = useOasisStore(s => s.placementVfxDuration)
  const setPlacementVfxDuration = useOasisStore(s => s.setPlacementVfxDuration)
  const previewPlacementSpell = useOasisStore(s => s.previewPlacementSpell)
  const startConjurePreview = useOasisStore(s => s.startConjurePreview)
  const placementPending = useOasisStore(s => s.placementPending)
  const cancelPlacement = useOasisStore(s => s.cancelPlacement)
  // Panel opacity driven by system-level uiOpacity setting (Settings gear menu)
  const opacity = settings.uiOpacity

  // ─═̷─ Collapsible world-tab sections ─═̷─
  type WorldSection = 'sky' | 'terrainBrush' | 'lights' | 'terrain'
  const [collapsedSections, setCollapsedSections] = useState<Set<WorldSection>>(() => {
    if (typeof window === 'undefined') return new Set()
    try {
      const stored = JSON.parse(localStorage.getItem('oasis-world-collapsed') || '[]')
      return new Set(stored as WorldSection[])
    } catch { return new Set() }
  })
  const toggleSection = (section: WorldSection) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section); else next.add(section)
      localStorage.setItem('oasis-world-collapsed', JSON.stringify([...next]))
      return next
    })
  }
  const terrainReliefActive = terrainHeights.some(height => Math.abs(height) > 0.001)

  // Update tier when provider changes
  const selectedProvider = PROVIDERS.find(p => p.name === provider) || PROVIDERS[0]
  const selectedTier = selectedProvider.tiers.find(t => t.id === tier) || selectedProvider.tiers[0]

  const handleProviderChange = useCallback((newProvider: ProviderName) => {
    setProvider(newProvider)
    const p = PROVIDERS.find(pp => pp.name === newProvider)
    // Default to LAST tier (best quality) when switching providers
    if (p) setTier(p.tiers[p.tiers.length - 1].id)
  }, [])

  const handleImgProviderChange = useCallback((newProvider: ProviderName) => {
    setImgProvider(newProvider)
    const p = PROVIDERS.find(pp => pp.name === newProvider)
    if (p) setImgTier(p.tiers[p.tiers.length - 1].id)
  }, [])

  // Provider objects for image section
  const imgSelectedProvider = PROVIDERS.find(p => p.name === imgProvider) || PROVIDERS[0]
  const imgSelectedTier = imgSelectedProvider.tiers.find(t => t.id === imgTier) || imgSelectedProvider.tiers[0]

  // ░▒▓ Dynamic pricing from admin dashboard ▓▒░
  const { pricing } = usePricing()
  const p = useCallback((key: string, fallback: number = 1) => {
    return pricing[key] ?? fallback
  }, [pricing])
  // Conjure price lookup — e.g. conjure_meshy_refine
  const conjurePrice = useCallback((prov: string, t: string) => {
    return p(getConjurePriceKey(prov, t))
  }, [p])

  // ░▒▓ Animation preset is hardcoded — walk is the universal default ▓▒░
  // Meshy: downloads free walk+run GLBs from rig result. Tripo: animate_retarget with 'walk'.

  // ═══════════════════════════════════════════════════════════════════════════
  // CAST THE SPELL
  // ═══════════════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════════
  // CAST THE SPELL — Text-to-3D
  // ═══════════════════════════════════════════════════════════════════════
  const handleCast = useCallback(async () => {
    if (!prompt.trim() || isCasting) return
    setError(null)
    setIsCasting(true)

    try {
      const options: Record<string, unknown> = {}
      if (characterMode) {
        options.characterMode = true
        options.characterOptions = { poseMode: 'a-pose' as const, topology: 'quad' as const, symmetry: true }
      }
      // ░▒▓ Auto-pipeline flag — backend chains rig after conjure ▓▒░
      if (characterMode && autoRig) {
        options.autoRig = true
      }

      await startConjure(prompt.trim(), provider, tier, Object.keys(options).length > 0 ? options as never : undefined)
      setPrompt('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Conjuration failed')
    } finally {
      setIsCasting(false)
    }
  }, [prompt, isCasting, provider, tier, startConjure, characterMode, autoRig])

  // ═══════════════════════════════════════════════════════════════════════
  // CAST THE SPELL — Image-to-3D
  // ═══════════════════════════════════════════════════════════════════════
  const handleImageCast = useCallback(async () => {
    if (!imageUrl.trim() || isCasting) return
    setError(null)
    setIsCasting(true)

    try {
      const options: Record<string, unknown> = {
        imageUrl: imageUrl.trim(),
      }
      // Optional prompt hint for image-to-3D
      const castPrompt = imgPrompt.trim() || 'image to 3D'
      if (imgCharacterMode) {
        options.characterMode = true
        options.characterOptions = { poseMode: 'a-pose' as const, topology: 'quad' as const, symmetry: true }
      }
      if (imgCharacterMode && imgAutoRig) {
        options.autoRig = true
      }

      await startConjure(castPrompt, imgProvider, imgTier, options as never)
      setImageUrl('')
      setImagePreview(null)
      setImgPrompt('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Conjuration failed')
    } finally {
      setIsCasting(false)
    }
  }, [imageUrl, isCasting, imgProvider, imgTier, imgPrompt, imgCharacterMode, imgAutoRig, startConjure])

  // ═══════════════════════════════════════════════════════════════════════════
  // CRAFT — LLM procedural geometry
  // ═══════════════════════════════════════════════════════════════════════════

  const handleCraft = useCallback(async () => {
    if (!prompt.trim()) return
    setError(null)
    // Capture prompt and clear immediately — allows firing next craft right away
    const craftPrompt = prompt.trim()
    setPrompt('')
    setActiveCrafts(n => n + 1)
    // Where the scene will stand: the conjuring effect plays there from the first second (the owner, 1 Dec).
    const stoodAt = derivePlayerCastSpawn(0).position
    const at = streamStart(stoodAt, derivePlayerCastSpawn(STREAM_DISTANCE).position)
    const endCraft = beginCraft(craftPrompt, at)
    // ░▒▓ WORLD ISOLATION — capture origin world at craft start ▓▒░
    const originWorldId = useOasisStore.getState().activeWorldId
    const place = craftPlacement(at, stoodAt)

    // Build iterative context — include previous scene if exists
    const lastScene = craftedScenes[craftedScenes.length - 1]
    const iterativePrompt = lastScene && craftHistory.length > 0
      ? `Previous scene "${lastScene.name}" had ${lastScene.objects.length} objects: ${JSON.stringify(lastScene.objects.slice(0, 5))}...\n\nUser wants: ${craftPrompt}`
      : craftPrompt

    // ░▒▓ STREAMING CRAFT — objects materialize one by one as the LLM thinks ▓▒░
    // 1. Create placeholder scene (triggers VFX, offset, undo)
    // 2. Stream tokens, parse partial JSON, update scene incrementally
    // 3. Finalize: library save, thumbnail, XP, world save
    const sceneId = `craft_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const placeholderScene: CraftedScene = {
      id: sceneId,
      name: 'Crafting...',
      prompt: craftPrompt,
      objects: [],
      position: at,
      model: craftModel,
      createdAt: new Date().toISOString(),
    }

    try {
      const res = await fetch(`${OASIS_BASE}/api/craft/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [CRAFT_INTERRUPT_HEADER]: 'rs' },
        body: JSON.stringify({ prompt: iterativePrompt, model: craftModel }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Unknown error' }))
        throw new Error(err.error || `HTTP ${res.status}`)
      }

      if (!res.body) throw new Error('No stream body')

      // Add placeholder scene to world — VFX plays, position offset calculated.
      // Guard: only add if we're still in the origin world. If the user switched worlds
      // while the fetch was in-flight, don't contaminate the new world with this craft.
      // The isolation block at stream-end will still save the result to the origin world.
      if (useOasisStore.getState().activeWorldId === originWorldId) {
        addCraftedScene(placeholderScene)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''
      let lastObjectCount = 0
      let interrupted = false

      while (true) {
        let chunk: ReadableStreamReadResult<Uint8Array>
        try { chunk = await reader.read() } catch { interrupted = true; break }
        if (chunk.done) break

        accumulated += decoder.decode(chunk.value, { stream: true })

        // Extract complete objects from the partial JSON stream
        const partial = extractPartialCraftData(accumulated)

        // Update scene name as soon as we parse it
        if (partial.name && partial.name !== 'Crafting...') {
          updateCraftedScene(sceneId, { name: partial.name })
        }

        // New objects found — update the scene so they materialize in the 3D view
        if (partial.objects.length > lastObjectCount) {
          updateCraftedScene(sceneId, place(partial.objects))
          lastObjectCount = partial.objects.length
        }
      }

      // ░▒▓ FINALIZE — stream complete, do the post-craft housekeeping ▓▒░
      const end = craftStreamEnd(accumulated)
      interrupted ||= end.interrupted
      const finalParsed = extractPartialCraftData(end.text)
      const finalScene: CraftedScene = {
        id: sceneId,
        name: finalParsed.name || 'Unnamed Scene',
        prompt: craftPrompt,
        ...place(finalParsed.objects),
        createdAt: placeholderScene.createdAt,
        model: craftModel,
      }

      if (finalParsed.objects.length === 0) {
        // LLM returned garbage — remove the placeholder
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
        throw new Error(interrupted ? 'The build was interrupted before the first piece arrived.' : 'LLM returned no valid objects')
      }

      if (end.timedOut) showNotice(craftStopLine('time'), 'info')
      else if (interrupted) setError('The build was interrupted. The pieces built so far were kept.')

      // Final update with cleaned data
      updateCraftedScene(sceneId, { name: finalScene.name, objects: finalScene.objects, position: finalScene.position })

      // ░▒▓ WORLD ISOLATION — if user switched worlds mid-craft ▓▒░
      const currentWorldId = useOasisStore.getState().activeWorldId
      if (currentWorldId !== originWorldId) {
        console.log(`[Forge:Craft:Stream] World changed during craft (${originWorldId} → ${currentWorldId}). Moving result to origin.`)
        // Remove from current world's store, save to origin via API
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
        try {
          const { updateWorldWithRetry } = await import('../../lib/forge/world-persistence')
          // Filter out the placeholder (sceneId) in case it snuck into an older remote-sync save path during the world
          // switch save, then append the completed final scene. Saved only if the origin world is still as loaded;
          // reloaded and applied again on a conflict.
          await updateWorldWithRetry(originWorldId, originState => {
            const withoutPlaceholder = (originState.craftedScenes || []).filter((s: { id: string }) => s.id !== sceneId)
            return { ...originState, craftedScenes: [...withoutPlaceholder, finalScene] }
          })
        } catch (saveErr) {
          console.error('[Forge:Craft:Stream] Failed to save to origin world:', saveErr)
        }
      }

      // Update scene library with the FINAL version (not the empty placeholder)
      addToSceneLibrary(finalScene).then(() =>
        getSceneLibrary().then(lib => useOasisStore.setState({ sceneLibrary: lib }))
      )
      // Thumbnail
      generateSingleCraftedThumbnail(finalScene).catch(() => {})
      // XP
      awardXp('CRAFT_SCENE', originWorldId)
      // Save world state
      dispatch({ type: 'SAVE_WORLD' })
      // Track conversation for iterative mode
      setCraftHistory(prev => [
        ...prev,
        { role: 'user', content: craftPrompt },
        { role: 'assistant', content: `Created "${finalScene.name}" with ${finalScene.objects.length} primitives` },
      ])

      console.log(`[Forge:Craft:Stream] Done: "${finalScene.name}" — ${finalScene.objects.length} objects streamed in`)

    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Craft failed')
      // Clean up placeholder if it exists and has no objects
      const existing = useOasisStore.getState().craftedScenes.find(s => s.id === sceneId)
      if (existing && existing.objects.length === 0) {
        dispatch({ type: 'REMOVE_CRAFTED_SCENE', payload: { id: sceneId } })
      }
    } finally {
      endCraft(useOasisStore.getState().craftedScenes.some(s => s.id === sceneId && s.objects.length > 0))
      setActiveCrafts(n => Math.max(0, n - 1))
    }
  }, [prompt, addCraftedScene, updateCraftedScene, craftedScenes, craftHistory, craftModel])

  // ═══════════════════════════════════════════════════════════════════════════
  // TERRAIN — LLM terrain generation
  // ═══════════════════════════════════════════════════════════════════════════


  // Enter key to cast/craft (Shift+Enter for newline) — terrain has its own inline input in World tab
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (mode === 'craft') handleCraft()
      else handleCast()
    }
  }, [mode, handleCast, handleCraft])

  // Enter key for image section prompt
  const handleImageKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleImageCast()
    }
  }, [handleImageCast])

  // ═══════════════════════════════════════════════════════════════════════════
  // DRAG HANDLERS (same pattern as CuratorStreamPopup)
  // ═══════════════════════════════════════════════════════════════════════════

  const handleDragStart = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.resize-handle')) return
    if ((e.target as HTMLElement).closest('button')) return
    if ((e.target as HTMLElement).closest('select')) return
    if ((e.target as HTMLElement).closest('textarea')) return
    setIsDragging(true)
    dragStart.current = { x: e.clientX - position.x, y: e.clientY - position.y }
    e.preventDefault()
  }, [position])

  const handleDrag = useCallback((e: MouseEvent) => {
    if (!isDragging) return
    setPosition({
      x: Math.max(0, Math.min(window.innerWidth - size.width, e.clientX - dragStart.current.x)),
      y: Math.max(0, Math.min(window.innerHeight - size.height, e.clientY - dragStart.current.y)),
    })
  }, [isDragging, size])

  const handleDragEnd = useCallback(() => setIsDragging(false), [])

  // ═══════════════════════════════════════════════════════════════════════════
  // RESIZE HANDLERS
  // ═══════════════════════════════════════════════════════════════════════════

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    setIsResizing(true)
    resizeStart.current = { width: size.width, height: size.height, x: e.clientX, y: e.clientY }
    e.preventDefault()
    e.stopPropagation()
  }, [size])

  const handleResize = useCallback((e: MouseEvent) => {
    if (!isResizing) return
    const deltaX = e.clientX - resizeStart.current.x
    const deltaY = e.clientY - resizeStart.current.y
    setSize({
      width: Math.max(350, resizeStart.current.width + deltaX),
      height: Math.max(400, resizeStart.current.height + deltaY),
    })
  }, [isResizing])

  const handleResizeEnd = useCallback(() => setIsResizing(false), [])

  // Global mouse events for drag/resize
  useEffect(() => {
    if (isDragging) {
      document.addEventListener('mousemove', handleDrag)
      document.addEventListener('mouseup', handleDragEnd)
    }
    if (isResizing) {
      document.addEventListener('mousemove', handleResize)
      document.addEventListener('mouseup', handleResizeEnd)
    }
    return () => {
      document.removeEventListener('mousemove', handleDrag)
      document.removeEventListener('mouseup', handleDragEnd)
      document.removeEventListener('mousemove', handleResize)
      document.removeEventListener('mouseup', handleResizeEnd)
    }
  }, [isDragging, isResizing, handleDrag, handleDragEnd, handleResize, handleResizeEnd])

  // The panel layer (src/lib/ui-kit/layers.ts): opened (from the spell book, over Mindcraft) it comes to the front of
  // the panels; Esc closes it when it is the topmost thing.
  const wizardZ = useLayer('wizard', 'panel', isOpen, onClose)

  if (!isOpen) return null

  const dock = wizardDockGeometry(viewportWidth, getWizardDockWidth())
  const startDockResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move = (e: PointerEvent) => setWizardDockWidth(window.innerWidth - WIZARD_DOCK_MARGIN - e.clientX)
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up) }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }

  const forgeColor = '#F97316' // orange-500

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER — The portal opens
  // ═══════════════════════════════════════════════════════════════════════════

  return createPortal(
    <KitPanel
      data-menu-portal="wizard-console"
      data-ui-panel
      icon={<span className="text-lg leading-none">🧙‍♂️</span>}
      title={<>{hostedVariant ? 'World Console' : 'Wizard Console'}{activeCount > 0 && <span className="ml-2 animate-pulse text-[11px]" title="Spells at work">&#9679; {activeCount}</span>}</>}
      onClose={onClose}
      style={{
        // Inline: the kit sets .kit-panel { position: relative }, which would beat a class.
        position: 'fixed',
        zIndex: wizardZ,
        top: WIZARD_DOCK_MARGIN,
        bottom: WIZARD_DOCK_MARGIN,
        right: WIZARD_DOCK_MARGIN,
        width: dock.width,
        // Placing: the console fades so the world behind it shows where the thing will land (owner, 10:22).
        opacity: placementPending ? 0.4 : 1,
        transition: 'opacity 180ms ease-out',
      }}
      onMouseDown={(e) => { e.stopPropagation(); useOasisStore.getState().bringPanelToFront('wizard') }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <style>{WIZARD_INNER_CSS}</style>
      {/* The left edge: drag sideways to make the console wider or narrower (remembered). */}
      {dock.side === 'right' && (
        <div
          className="absolute -left-1.5 top-0 bottom-0 z-10 w-3 cursor-ew-resize"
          onPointerDown={startDockResize}
          onDoubleClick={() => setWizardDockWidth(null)}
          title="Drag to resize (double-click: back to a third of the screen)"
          data-wizard-dock-handle
        />
      )}
      <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex-shrink-0" data-wizard-tabs>
        <KitTabs
          tabs={visibleTabs.map(tab => ({ id: tab.key, label: <span className="whitespace-nowrap">{tab.icon}{dock.width >= 520 ? ` ${tab.label}` : ''}</span>, title: tab.title }))}
          active={mode}
          onChange={id => setMode(id)}
        />
      </div>

      {/* ─═̷─═̷─ PLACEMENT MODE INDICATOR ─═̷─═̷─ */}
      {placementPending && (
        <div className="px-3 py-1.5 border-b border-yellow-700/30 flex items-center justify-between flex-shrink-0 animate-pulse"
          style={{ background: 'rgba(60, 40, 0, 0.3)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-yellow-400 text-sm">&#9670;</span>
            <span className="text-[10px] text-yellow-300 font-mono">PLACEMENT MODE</span>
            <span className="text-[9px] text-yellow-500/60 font-mono">click ground to place {placementPending.name}</span>
          </div>
          <button
            onClick={() => cancelPlacement()}
            className="text-[9px] text-gray-400 hover:text-red-400 font-mono border border-gray-700/30 rounded px-1.5 py-0.5"
          >
            ESC cancel
          </button>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
           ░▒▓█ CONJURE SECTIONS — Text-to-3D + Image-to-3D █▓▒░
           Two collapsible sections, each with own provider/tier/char/pipeline
           ═══════════════════════════════════════════════════════════════════ */}
      {mode === 'conjure' && (
        <div className="border-b border-gray-700/30 flex-shrink-0">

          {/* ░▒▓ TEXT-TO-3D SECTION ▓▒░ */}
          <div>
            <button
              onClick={() => setConjureExpanded(conjureExpanded === 'text' ? 'image' : 'text')}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-orange-500/5 transition-colors cursor-pointer"
              style={{ background: conjureExpanded === 'text' ? 'rgba(249, 115, 22, 0.06)' : 'rgba(20, 20, 20, 0.5)' }}
            >
              <span className="text-[11px] text-orange-300/90 uppercase tracking-wider font-mono font-medium flex items-center gap-1.5">
                <span className={`text-xs text-orange-400/70 transition-transform duration-150 inline-block ${conjureExpanded === 'text' ? 'rotate-90' : ''}`}>&#9654;</span>
                Text to 3D
              </span>
              <span className="text-[9px] text-gray-400 font-mono">
                {selectedProvider.displayName} / {selectedTier.name}
              </span>
            </button>
            <Roll open={conjureExpanded === 'text'}>{() => (
              <div className="px-3 pb-2 space-y-2" style={{ background: 'rgba(20, 20, 20, 0.3)' }}>
                {/* Provider + Tier row */}
                <div className="flex items-center gap-2 pt-1">
                  <select value={provider} onChange={(e) => handleProviderChange(e.target.value as ProviderName)}
                    className="text-[11px] bg-black/60 border border-gray-700 rounded px-2 py-1 text-gray-300 focus:border-orange-500/50 focus:outline-none cursor-pointer">
                    {PROVIDERS.map(p => <option key={p.name} value={p.name}>{p.displayName}</option>)}
                  </select>
                  <select value={tier} onChange={(e) => setTier(e.target.value)}
                    className="text-[11px] bg-black/60 border border-gray-700 rounded px-2 py-1 text-gray-300 focus:border-orange-500/50 focus:outline-none cursor-pointer">
                    {selectedProvider.tiers.map(t => { const cost = conjurePrice(selectedProvider.name, t.id); return <option key={t.id} value={t.id}>{t.name} ({cost} cr)</option> })}
                  </select>
                  <span className="text-[9px] text-orange-400/70 font-mono ml-auto">~{selectedTier.estimatedSeconds}s | {conjurePrice(provider, tier)} cr</span>
                </div>

                {/* Stuff / Character toggle + auto-pipeline */}
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex rounded overflow-hidden border border-gray-700/40">
                    <button onClick={() => { setCharacterMode(false); setAutoRig(false) }}
                      aria-pressed={!characterMode}
                      className={`text-[10px] px-2 py-0.5 font-mono transition-colors ${!characterMode ? 'bg-orange-500/20 text-orange-300' : 'text-gray-400 hover:text-gray-300 bg-black/30'}`}
                      title="Object/stuff mode — standard 3D model">
                      {'\uD83D\uDCE6'} Stuff
                    </button>
                    <button onClick={() => setCharacterMode(true)}
                      aria-pressed={characterMode}
                      className={`text-[10px] px-2 py-0.5 font-mono transition-colors ${characterMode ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:text-gray-300 bg-black/30'}`}
                      title="Character mode: A-pose, quad topology, symmetric mesh (riggable)">
                      {'\uD83E\uDDCD'} Character
                    </button>
                  </div>
                  {characterMode && (
                    <>
                      <label className="flex items-center gap-1 cursor-pointer" title={`Auto-rig after generation completes (${p('post_rig', 0.75)} cr)`}>
                        <input type="checkbox" checked={autoRig} onChange={(e) => setAutoRig(e.target.checked)}
                          className="w-3 h-3 rounded border-gray-600 bg-black/60 accent-amber-500" />
                        <span className="text-[10px] text-amber-400/70 font-mono">Auto-rig ({p('post_rig', 0.75)} cr)</span>
                      </label>
                    </>
                  )}
                </div>

                {/* Prompt + Cast button */}
                <div className="flex gap-2">
                  <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={handleKeyDown}
                    disabled={isCasting} rows={2}
                    placeholder="a crystal dragon perched on a floating rock..."
                    className="flex-1 text-xs bg-black/60 border border-gray-700 rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-orange-500/50 disabled:opacity-50" />
                  <KitButton variant="primary" className="self-end" onClick={handleCast} disabled={!prompt.trim() || isCasting}
                    title={`Costs ${conjurePrice(provider, tier)}${autoRig ? ` + ${p('post_rig', 0.75)} rig` : ''} credits`}>
                    {isCasting ? '...' : characterMode ? (autoRig ? '\uD83E\uDDCD\u2192\u2699' : 'Cast \uD83E\uDDCD') : 'Cast \u2728'}
                  </KitButton>
                </div>
              </div>
            )}</Roll>
          </div>

          {/* ░▒▓ IMAGE-TO-3D SECTION ▓▒░ */}
          <div className="border-t border-gray-700/20">
            <button
              onClick={() => setConjureExpanded(conjureExpanded === 'image' ? 'text' : 'image')}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-pink-500/5 transition-colors cursor-pointer"
              style={{ background: conjureExpanded === 'image' ? 'rgba(236, 72, 153, 0.06)' : 'rgba(20, 20, 20, 0.5)' }}
            >
              <span className="text-[11px] text-pink-300/90 uppercase tracking-wider font-mono font-medium flex items-center gap-1.5">
                <span className={`text-xs text-pink-400/70 transition-transform duration-150 inline-block ${conjureExpanded === 'image' ? 'rotate-90' : ''}`}>&#9654;</span>
                Image to 3D
                {imageUrl.trim() && <span className="text-[8px] text-pink-400 ml-1">&#9679;</span>}
              </span>
              <span className="text-[9px] text-gray-400 font-mono">
                {imgSelectedProvider.displayName} / {imgSelectedTier.name}
              </span>
            </button>
            <Roll open={conjureExpanded === 'image'}>{() => (
              <div className="px-3 pb-2 space-y-2" style={{ background: 'rgba(20, 20, 20, 0.3)' }}>
                {/* Drop zone / file picker */}
                <div
                  className="flex items-center gap-2 mt-1 cursor-pointer rounded border border-dashed border-pink-700/40 hover:border-pink-500/60 px-2 py-1.5 transition-colors"
                  onClick={() => imageFileRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation() }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const file = e.dataTransfer.files[0]; if (file) handleImageFile(file) }}
                >
                  {imagePreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imagePreview} alt="preview" className="w-10 h-10 rounded object-cover border border-pink-500/30" />
                  ) : (
                    <span className="text-pink-500/50 text-lg">&#128247;</span>
                  )}
                  <span className="text-[10px] text-pink-400/60 font-mono flex-1">
                    {imagePreview ? 'Image loaded' : 'Drop image or click to browse'}
                  </span>
                  {imageUrl.trim() && (
                    <button onClick={(e) => { e.stopPropagation(); setImageUrl(''); setImagePreview(null) }}
                      className="text-[10px] text-pink-500 hover:text-pink-300">&#215;</button>
                  )}
                </div>
                <input ref={imageFileRef} type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const file = e.target.files?.[0]; if (file) handleImageFile(file) }} />

                {/* URL paste input */}
                <input type="text" value={imageUrl.startsWith('data:') ? '' : imageUrl}
                  onChange={(e) => { setImageUrl(e.target.value); setImagePreview(null) }}
                  placeholder="or paste public image URL..."
                  className="w-full text-[11px] bg-black/60 border border-pink-700/30 rounded px-2 py-1 text-gray-300 placeholder-gray-600 focus:border-pink-500/50 focus:outline-none font-mono" />

                {/* Provider + Tier row */}
                <div className="flex items-center gap-2">
                  <select value={imgProvider} onChange={(e) => handleImgProviderChange(e.target.value as ProviderName)}
                    className="text-[11px] bg-black/60 border border-gray-700 rounded px-2 py-1 text-gray-300 focus:border-pink-500/50 focus:outline-none cursor-pointer">
                    {PROVIDERS.map(p => <option key={p.name} value={p.name}>{p.displayName}</option>)}
                  </select>
                  <select value={imgTier} onChange={(e) => setImgTier(e.target.value)}
                    className="text-[11px] bg-black/60 border border-gray-700 rounded px-2 py-1 text-gray-300 focus:border-pink-500/50 focus:outline-none cursor-pointer">
                    {imgSelectedProvider.tiers.map(t => { const cost = conjurePrice(imgSelectedProvider.name, t.id); return <option key={t.id} value={t.id}>{t.name} ({cost} cr)</option> })}
                  </select>
                  <span className="text-[9px] text-orange-400/70 font-mono ml-auto">~{imgSelectedTier.estimatedSeconds}s | {conjurePrice(imgProvider, imgTier)} cr</span>
                </div>

                {/* Stuff / Character toggle + auto-pipeline */}
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex rounded overflow-hidden border border-gray-700/40">
                    <button onClick={() => { setImgCharacterMode(false); setImgAutoRig(false) }}
                      aria-pressed={!imgCharacterMode}
                      className={`text-[10px] px-2 py-0.5 font-mono transition-colors ${!imgCharacterMode ? 'bg-pink-500/20 text-pink-300' : 'text-gray-400 hover:text-gray-300 bg-black/30'}`}
                      title="Object/stuff mode — standard 3D model">
                      {'\uD83D\uDCE6'} Stuff
                    </button>
                    <button onClick={() => setImgCharacterMode(true)}
                      aria-pressed={imgCharacterMode}
                      className={`text-[10px] px-2 py-0.5 font-mono transition-colors ${imgCharacterMode ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:text-gray-300 bg-black/30'}`}
                      title="Character mode: A-pose, quad topology, symmetric mesh (riggable)">
                      {'\uD83E\uDDCD'} Character
                    </button>
                  </div>
                  {imgCharacterMode && (
                    <>
                      <label className="flex items-center gap-1 cursor-pointer" title={`Auto-rig after generation completes (${p('post_rig', 0.75)} cr)`}>
                        <input type="checkbox" checked={imgAutoRig} onChange={(e) => setImgAutoRig(e.target.checked)}
                          className="w-3 h-3 rounded border-gray-600 bg-black/60 accent-amber-500" />
                        <span className="text-[10px] text-amber-400/70 font-mono">Auto-rig ({p('post_rig', 0.75)} cr)</span>
                      </label>
                    </>
                  )}
                </div>

                {/* Optional prompt hint + Cast button */}
                <div className="flex gap-2">
                  <input type="text" value={imgPrompt} onChange={(e) => setImgPrompt(e.target.value)}
                    onKeyDown={handleImageKeyDown}
                    placeholder="optional: describe the object..."
                    className="flex-1 text-xs bg-black/60 border border-gray-700 rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-pink-500/50" />
                  <KitButton variant="primary" className="self-end" onClick={handleImageCast} disabled={!imageUrl.trim() || isCasting}
                    title={`Costs ${conjurePrice(imgProvider, imgTier)}${imgAutoRig ? ` + ${p('post_rig', 0.75)} rig` : ''} credits`}>
                    {isCasting ? '...' : imgCharacterMode ? (imgAutoRig ? '\uD83D\uDCF7\u2192\u2699' : 'Cast \uD83D\uDCF7\uD83E\uDDCD') : 'Cast \uD83D\uDCF7'}
                  </KitButton>
                </div>
              </div>
            )}</Roll>
          </div>

        </div>
      )}

      {/* ─═̷─═̷─ CRAFT MODE info bar + model selector + animated toggle ─═̷─═̷─ */}
      {mode === 'craft' && (
        <div className="px-3 py-2 border-b border-gray-700/30 flex items-center justify-between flex-shrink-0"
          style={{ background: 'rgba(20, 20, 20, 0.5)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-xs text-blue-400/70 font-mono">LLM craft</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[9px] text-gray-500 font-mono">{craftedScenes.length} scene{craftedScenes.length !== 1 ? 's' : ''}</span>
            <select
              value={craftModel}
              onChange={(e) => setCraftModel(e.target.value)}
              className="text-[10px] bg-black/60 border border-blue-700/30 rounded px-1.5 py-0.5 text-blue-300 font-mono cursor-pointer focus:outline-none focus:border-blue-500/50 appearance-none"
              style={{ backgroundImage: 'none' }}
              title="LLM model for crafting + terrain"
            >
              {craftChoices.filter(m => m.id === craftModel && !CRAFT_MODEL_OPTIONS.includes(m)).map(m => (
                <option key={m.id} value={m.id}>{m.label} · {isSubscription(m.provider) ? 'Subscription' : 'API'}</option>
              ))}
              {CRAFT_MODEL_OPTIONS.map(model => (
                <option key={model.id} value={model.id}>{model.label}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Terrain info bar removed — now inline in World tab */}

      {/* Transform controls bar moved to ObjectInspector — R/T/Y hotkeys still work globally */}

      {/* ─═̷─═̷─ CRAFT SPELL INPUT (only in craft mode — conjure has inline inputs) ─═̷─═̷─ */}
      {mode === 'craft' && (
      <div className="px-3 py-2 flex gap-2 flex-shrink-0">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={2}
          placeholder="craft a red house with a blue door and chimney..."
          className="flex-1 text-xs bg-black/60 border border-blue-700/40 rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-blue-500/50"
        />
        <KitButton
          variant="primary"
          className="self-end"
          onClick={handleCraft}
          disabled={!prompt.trim()}
          title="Craft scene from description"
        >
          {activeCrafts > 0 ? `Craft \u2699 (${activeCrafts})` : 'Craft \u2699'}
        </KitButton>
      </div>
      )}

      {/* Error display */}
      {error && (
        <div className="px-3 pb-1 flex-shrink-0">
          <div className={`text-[10px] rounded px-2 py-1 ${
            error.includes('Insufficient credits')
              ? 'text-amber-400 bg-amber-500/10 border border-amber-500/20'
              : 'text-red-400 bg-red-500/10 border border-red-500/20'
          }`}>
            {error}
            <button
              onClick={() => setError(null)}
              className={`ml-2 ${error.includes('Insufficient credits') ? 'text-amber-500 hover:text-amber-300' : 'text-red-500 hover:text-red-300'}`}
            >
              &#215;
            </button>
          </div>
        </div>
      )}

      {/* ─══ॐ══─ GALLERY / WORLD / ASSETS / PLACED / SETTINGS ─══ॐ══─ */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
        {mode === 'world' ? (
          <div className="space-y-4">

            <EnvironmentTab />

            {/* ░▒▓█ WORLD IMPORT/EXPORT █▓▒░ */}
            <div className="flex gap-2 pt-2 border-t border-gray-800/50">
              <button
                onClick={async () => {
                  const json = await exportCurrentWorld()
                  if (!json) return
                  const blob = new Blob([json], { type: 'application/json' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  const worldName = worldRegistry.find(w => w.id === activeWorldId)?.name || 'world'
                  a.href = url
                  a.download = `${worldName.replace(/\s+/g, '-').toLowerCase()}.oasis.json`
                  a.click()
                  URL.revokeObjectURL(url)
                }}
                className="text-[10px] text-blue-400/70 hover:text-blue-300 font-mono border border-blue-500/20 rounded px-2 py-0.5"
              >
                Export world
              </button>
              <label
                className="text-[10px] text-amber-200/80 hover:text-amber-100 font-mono border border-amber-700/50 rounded-[3px] px-2 py-0.5 cursor-pointer"
              >
                Import world
                <input
                  type="file"
                  accept=".json,.oasis.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const reader = new FileReader()
                    reader.onload = async () => {
                      const result = await importWorldFromJson(reader.result as string)
                      if (!result) setError('Failed to import world — invalid format')
                    }
                    reader.readAsText(file)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>

          </div>
        ) : mode === 'assets' ? (
          previewAsset ? (
            /* ░▒▓█ 3D PREVIEW — Catalog asset █▓▒░ */
            <ModelPreviewPanel
              asset={previewAsset}
              onBack={() => {
                setPreviewAsset(null)
                requestAnimationFrame(() => {
                  if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
                })
              }}
              onPlace={(a) => {
                enterPlacementMode({ type: 'catalog', catalogId: a.id, name: a.name, path: a.path, defaultScale: a.defaultScale })
                setPreviewAsset(null)
              }}
              accentColor="#EAB308"
              canvasHeight={260}
            />
          ) : previewConjured ? (
            /* ░▒▓█ 3D PREVIEW — Conjured GLB model █▓▒░ */
            <ModelPreviewPanel
              asset={{
                id: previewConjured.id,
                name: previewConjured.displayName || previewConjured.prompt.slice(0, 40),
                path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : '',
                category: 'props',
                defaultScale: previewConjured.scale ?? 1,
              }}
              onBack={() => {
                setPreviewConjured(null)
                requestAnimationFrame(() => {
                  if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
                })
              }}
              onPlace={() => {
                enterPlacementMode({
                  type: 'conjured',
                  name: (previewConjured.displayName || previewConjured.prompt).slice(0, 24),
                  path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : undefined,
                  defaultScale: previewConjured.scale ?? 1,
                })
                setPreviewConjured(null)
              }}
              accentColor="#F97316"
              canvasHeight={400}
            />
          ) : previewCrafted ? (
            /* ░▒▓█ 3D PREVIEW — Crafted primitive scene █▓▒░ */
            <CraftedPreviewPanel
              scene={previewCrafted}
              onBack={() => {
                setPreviewCrafted(null)
                requestAnimationFrame(() => {
                  if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
                })
              }}
              onPlace={(scene) => {
                enterPlacementMode({
                  type: 'crafted',
                  sceneId: scene.id,
                  name: scene.name,
                })
                setPreviewCrafted(null)
              }}
              accentColor="#3B82F6"
              canvasHeight={400}
            />
          ) : (
          <>
            {/* ░▒▓ ONE ROW OF SMALL CATEGORIES — the catalog's, then Portals and Functional (owner, 13:15).
                Conjured, Crafted and Images left the catalog: they live in Conjuring, Crafting and Media. ▓▒░ */}
            <div className="mb-2">
              <CatalogCategories
                items={[
                  ...['all', ...Array.from(new Set(MODEL_CATALOG.map(a => a.category)))].map(cat => ({
                    id: `cat:${cat}`,
                    label: cat === 'all' ? 'all' : cat.replace(/-/g, ' '),
                    count: cat === 'all' ? MODEL_CATALOG.length : MODEL_CATALOG.filter(a => a.category === cat).length,
                  })),
                  { id: 'portals', label: 'portals', count: PORTAL_GATE_VARIANT_DEFS.length, title: 'Gates to other worlds', special: true },
                  { id: 'spatial', label: 'functional', count: FUNCTIONAL_COUNT, title: 'Summoning Circle and interactive controls', special: true },
                ]}
                active={assetSubTab === 'portals' || assetSubTab === 'spatial' ? assetSubTab : `cat:${assetCategory}`}
                onChange={id => {
                  if (id === 'portals' || id === 'spatial') { setAssetSubTab(id); return }
                  setAssetSubTab('catalog')
                  setAssetCategory(id.slice(4))
                }}
              />
            </div>

            {/* ░▒▓ CATALOG SUB-TAB — Pre-made Quaternius models ▓▒░ */}
            {assetSubTab === 'catalog' && (
              <>
                {/* Catalog grid — unified AssetCard */}
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                  {MODEL_CATALOG
                    .filter(a => assetCategory === 'all' || a.category === assetCategory)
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
                      onClick={() => enterPlacementMode({ type: 'catalog', catalogId: asset.id, name: asset.name, path: asset.path, defaultScale: asset.defaultScale })}
                      onInfo={() => {
                        if (scrollRef.current) savedScrollTop.current = scrollRef.current.scrollTop
                        setPreviewAsset(asset)
                      }}
                    />
                  ))}
                </div>
              </>
            )}

            {/* ░▒▓ CONJURED SUB-TAB — Text-to-3D creations ▓▒░ */}
            {assetSubTab === 'portals' && (() => {
              const targetWorlds = worldRegistry.filter(world =>
                world.id !== activeWorldId &&
                world.visibility !== 'core' &&
                world.visibility !== 'template'
              )
              const selectedTarget = portalTargetWorldId
                ? targetWorlds.find(world => world.id === portalTargetWorldId)
                : undefined
              const portalAction = buildPortalActionForPreset({
                preset: portalActionPreset,
                selectedTarget,
                externalUrl: portalExternalUrl,
                lockedMessage: portalLockedMessage,
                demoRouterPath: DEMO_ROUTER_PATH,
              })
              const portalSubtitle = portalPlacementSubtitle(portalAction, selectedTarget)
              return (
                <>
                  <KitCard className="p-2 mb-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold font-mono uppercase tracking-wider opacity-90">Portal actions</div>
                        <div className="text-[9px] opacity-60">Place world, creation, external, or locked gates.</div>
                      </div>
                      <div className="w-[155px] shrink-0">
                        <KitSelectField
                          aria-label="Portal action"
                          value={portalActionPreset}
                          onChange={event => setPortalActionPreset(event.target.value as typeof portalActionPreset)}
                          className="!px-2 !py-1 !text-[11px] font-mono"
                        >
                          <option value="load_world">Existing world</option>
                          <option value="demo_router">Demo router</option>
                          <option value="create_private">Create private</option>
                          <option value="create_public">Create public</option>
                          <option value="create_ffa">Create FFA</option>
                          <option value="external_url">External URL</option>
                          <option value="locked_message">Locked message</option>
                        </KitSelectField>
                      </div>
                    </div>
                    {portalActionPreset === 'load_world' && (
                      <KitSelectField
                        aria-label="Target world"
                        value={selectedTarget?.id || ''}
                        onChange={event => setPortalTargetWorldId(event.target.value)}
                        className="!px-2 !py-1 !text-[11px] font-mono"
                      >
                        <option value="">{targetWorlds.length === 0 ? 'No target worlds' : 'Choose target world'}</option>
                        {targetWorlds.map(world => (
                          <option key={world.id} value={world.id}>{world.name}</option>
                        ))}
                      </KitSelectField>
                    )}
                    {portalActionPreset === 'external_url' && (
                      <KitTextField
                        aria-label="External URL"
                        value={portalExternalUrl}
                        onChange={event => setPortalExternalUrl(event.target.value)}
                        className="!px-2 !py-1 !text-[11px] font-mono"
                        placeholder={CONJURE_PORTAL_URL}
                      />
                    )}
                    {portalActionPreset === 'locked_message' && (
                      <KitTextField
                        aria-label="Locked message"
                        value={portalLockedMessage}
                        onChange={event => setPortalLockedMessage(event.target.value)}
                        className="!px-2 !py-1 !text-[11px] font-mono"
                        placeholder="Reach level 5 to enter."
                      />
                    )}
                  </KitCard>
                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                    {PORTAL_GATE_VARIANT_DEFS.map(style => (
                      <AssetCard
                        key={style.id}
                        id={style.id}
                        name={style.label}
                        type="portal"
                        thumbnailUrl={`${portalThumbPath(style.id)}?v=${portalThumbVersion}`}
                        accentColor={style.accent}
                        subtitle={portalSubtitle}
                        onClick={() => {
                          if (!portalAction) return
                          enterPlacementMode(buildPortalPlacementPending({
                            variant: style.id as PortalGateVariant,
                            action: portalAction,
                            selectedTarget,
                          }))
                        }}
                      />
                    ))}
                  </div>
                </>
              )
            })()}

            {assetSubTab === 'spatial' && (
              <>
                <KitCard className="p-2 mb-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-bold font-mono uppercase tracking-wider opacity-90">Functional primitives</div>
                      <div className="text-[9px] opacity-60">Place a summoning circle or add controls for sites, menus and kiosks.</div>
                    </div>
                  </div>
                </KitCard>
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                  <FunctionalCards />
                </div>
              </>
            )}

            {assetSubTab === 'conjured' && (
              <>
                {conjuredAssets.filter(a => a.status === 'ready').length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                    <div className="text-3xl mb-2">{'\u{1F52E}'}</div>
                    <div className="text-xs">No conjured assets yet</div>
                    <div className="text-[10px] mt-1 text-gray-500">Use the Conjure tab to create 3D models from text</div>
                  </div>
                ) : (
                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsConjured}, minmax(0, 1fr))` }}>
                    {[...conjuredAssets].filter(a => a.status === 'ready').sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(asset => (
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
                        onClick={() => {
                          savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
                          setPreviewConjured(asset)
                        }}
                        onDelete={() => {
                          requestPermanentDelete({
                            itemName: asset.displayName || asset.prompt.slice(0, 30),
                            usageUrl: `${OASIS_BASE}/api/worlds/asset-usage?url=${encodeURIComponent(asset.id)}&currentWorldId=${encodeURIComponent(activeWorldId)}&type=conjured`,
                            onConfirm: () => deleteAsset(asset.id),
                          })
                        }}
                        badges={<>
                          {asset.action === 'rig' && (
                            <span className="px-1 py-px rounded text-[7px] font-mono bg-amber-500/20 text-amber-400 border border-amber-500/30">{'\u2699'} rigged</span>
                          )}
                          {asset.action === 'animate' && (
                            <span className="px-1 py-px rounded text-[7px] font-mono bg-green-500/20 text-green-400 border border-green-500/30">{'\uD83C\uDFC3'} anim</span>
                          )}
                          {asset.characterMode && !asset.action && (
                            <span className="px-1 py-px rounded text-[7px] font-mono bg-purple-500/15 text-purple-400/60">{'\uD83E\uDDCD'}</span>
                          )}
                        </>}
                      />
                    ))}
                  </div>
                )}
              </>
            )}

            {/* ░▒▓ CRAFTED SUB-TAB — Global scene library (not per-world) ▓▒░ */}
            {assetSubTab === 'crafted' && (
              <>
                {sceneLibrary.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                    <div className="text-3xl mb-2">{'\u{1F3A8}'}</div>
                    <div className="text-xs">No crafted scenes yet</div>
                    <div className="text-[10px] mt-1 text-gray-500">Use the Craft tab to build scenes from text</div>
                  </div>
                ) : (
                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCrafted}, minmax(0, 1fr))` }}>
                    {[...sceneLibrary].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(scene => {
                      const isInWorld = craftedScenes.some(s => s.id === scene.id)
                      return (
                        <AssetCard
                          key={scene.id}
                          id={scene.id}
                          name={scene.name}
                          type="crafted"
                          thumbnailUrl={scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`}
                          isInWorld={isInWorld}
                          accentColor="#3B82F6"
                          subtitle={`${scene.objects.length} primitives`}
                          onClick={() => {
                            savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
                            setPreviewCrafted(scene)
                          }}
                          onDelete={() => {
                            requestPermanentDelete({
                              itemName: scene.name,
                              onConfirm: async () => { await deleteFromLibrary(scene.id) },
                            })
                          }}
                        />
                      )
                    })}
                  </div>
                )}
              </>
            )}

            {/* ░▒▓ IMAGES SUB-TAB — Generated images from Imagine ▓▒░ */}
            {assetSubTab === 'images' && (
              <>
                {generatedImages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                    <div className="text-3xl mb-2">{'\u{1F3A8}'}</div>
                    <div className="text-xs">No generated images yet</div>
                    <div className="text-[10px] mt-1 text-gray-500">Use the Imagine tab to generate images</div>
                  </div>
                ) : (
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsMedia}, minmax(0, 1fr))` }}>
                      {[...generatedImages].reverse().map(img => {
                        const placedCount = placedCatalogAssets.filter(ca => ca.imageUrl === img.url).length
                        const isPlaced = placedCount > 0
                        return (
                          <AssetCard
                            key={img.id}
                          id={img.id}
                          name={img.prompt}
                          type="media-image"
                          thumbnailUrl={img.url}
                          mediaUrl={img.url}
                            isInWorld={isPlaced}
                            accentColor="#EC4899"
                            subtitle={new Date(img.createdAt).toLocaleDateString()}
                            onClick={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url }))}
                            onDelete={() => {
                              requestPermanentDelete({
                                itemName: img.prompt.slice(0, 30) || 'generated image',
                                placedCount,
                                usageUrl: `${OASIS_BASE}/api/worlds/asset-usage?url=${encodeURIComponent(img.url)}&currentWorldId=${encodeURIComponent(activeWorldId)}&type=media`,
                                onConfirm: async () => { removeGeneratedImage(img.id) },
                              })
                            }}
                          onDownload={(_, url) => {
                            const a = document.createElement('a')
                            a.href = url
                            a.download = `${img.prompt.slice(0, 30).replace(/[^a-zA-Z0-9 ]/g, '').trim() || 'oasis-image'}.${url.split('.').pop() || 'png'}`
                            a.click()
                          }}
                          onUseAsTile={() => {
                            const presetId = `custom_${img.id}`
                            if (!customGroundPresets.some(p => p.id === presetId)) {
                              addCustomGroundPreset({
                                id: presetId,
                                name: img.prompt.slice(0, 20),
                                icon: '\u{1F3A8}',
                                color: '#888888',
                                assetName: '',
                                tileRepeat: 8,
                                customTextureUrl: img.tileUrl,
                              })
                            }
                            enterPaintMode(presetId)
                          }}
                          onViewFullscreen={() => setAssetsLightboxUrl(img.url)}
                          onPlaceWithFrame={() => enterPlacementMode(buildImagePlacementPending({ name: img.prompt.slice(0, 24), imageUrl: img.url, frameStyle: 'gilded' }))}
                        />
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </>
          )

        ) : mode === 'placed' ? (
          <>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] text-gray-300 uppercase tracking-widest font-mono">
                ── Placed Objects ──
              </span>
              <span className="text-[10px] opacity-70 font-mono">
                {worldConjuredAssetIds.length + placedCatalogAssets.length + craftedScenes.length + portalGates.length + spatialWebObjects.length + worldLights.length + placedAgentWindows.length} total
              </span>
            </div>

            {worldConjuredAssetIds.length === 0 && placedCatalogAssets.length === 0 && craftedScenes.length === 0 && portalGates.length === 0 && spatialWebObjects.length === 0 && worldLights.length === 0 && placedAgentWindows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                <div className="text-3xl mb-2">&#128203;</div>
                <div className="text-xs">No objects placed yet</div>
                <div className="text-[10px] mt-1 text-gray-500">Conjure, craft, or add from the Asset catalog</div>
              </div>
            ) : (
              <div className="space-y-2">
                {/* G belongs to this window while it is open; the beam needs the cursor on the thing. */}
                {!isProbablyMobileDevice() && (
                  <p className="text-[11px] leading-snug opacity-80" data-placed-move-hint>
                    To move a picked thing: close this window, point at it and press {keyShort(controlCode('carry'))}.
                  </p>
                )}
                {/* ── CONJURED ── */}
                {worldConjuredAssetIds.length > 0 && (
                  <>
                    <div className="text-[9px] text-purple-400/60 uppercase tracking-wider font-mono mt-1 mb-0.5">✨ Conjured ({worldConjuredAssetIds.length})</div>
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsConjured}, minmax(0, 1fr))` }}>
                      {worldConjuredAssetIds.map(id => {
                        const asset = conjuredAssets.find(a => a.id === id)
                        if (!asset || asset.status !== 'ready') return null
                        return (
                          <AssetCard
                            key={id}
                            id={id}
                            name={(asset.displayName || asset.prompt).slice(0, 30)}
                            type="placed"
                            thumbnailUrl={asset.thumbnailUrl || undefined}
                            subtitle={asset.provider}
                            accentColor={selectedObjectId === id ? '#3B82F6' : '#F97316'}
                            isInWorld
                            onClick={() => {
                              if (selectedObjectId === id) { selectObject(null); setInspectedObject(null) }
                              else {
                                selectObject(id); setInspectedObject(id)
                              }
                            }}
                            onDelete={() => removeConjuredAssetFromWorld(id)}
                          />
                        )
                      })}
                    </div>
                  </>
                )}

                {/* ── CATALOG ── */}
                {placedCatalogAssets.length > 0 && (
                  <>
                    <div className="text-[9px] opacity-70 uppercase tracking-wider font-mono mt-2 mb-0.5">📦 Catalog ({placedCatalogAssets.length})</div>
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                      {placedCatalogAssets.map(ca => (
                        <AssetCard
                          key={ca.id}
                          id={ca.id}
                          name={ca.name}
                          type="placed"
                          thumbnailUrl={ca.imageUrl || (ca.catalogId ? catalogThumbUrl(ca.catalogId) : undefined)}
                          subtitle={ca.imageUrl ? 'image' : 'catalog'}
                          accentColor={selectedObjectId === ca.id ? '#3B82F6' : '#06B6D4'}
                          isInWorld
                          onClick={() => {
                            if (selectedObjectId === ca.id) { selectObject(null); setInspectedObject(null) }
                            else {
                              selectObject(ca.id); setInspectedObject(ca.id)
                            }
                          }}
                          onDelete={() => removeCatalogAsset(ca.id)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {/* ── CRAFTED ── */}
                {craftedScenes.length > 0 && (
                  <>
                    <div className="text-[9px] text-amber-400/60 uppercase tracking-wider font-mono mt-2 mb-0.5">⚒️ Crafted ({craftedScenes.length})</div>
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCrafted}, minmax(0, 1fr))` }}>
                      {craftedScenes.map(scene => (
                        <AssetCard
                          key={scene.id}
                          id={scene.id}
                          name={scene.name}
                          type="placed"
                          thumbnailUrl={scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`}
                          subtitle={`${scene.objects.length} prims`}
                          accentColor={selectedObjectId === scene.id ? '#3B82F6' : '#3B82F6'}
                          isInWorld
                          onClick={() => {
                            if (selectedObjectId === scene.id) { selectObject(null); setInspectedObject(null) }
                            else {
                              selectObject(scene.id); setInspectedObject(scene.id)
                            }
                          }}
                          onDelete={() => removeCraftedScene(scene.id)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {/* ── LIGHTS — keep as list rows (no thumbnails for lights) ── */}
                {portalGates.length > 0 && (
                  <>
                    <div className="text-[9px] opacity-70 uppercase tracking-wider font-mono mt-2 mb-0.5">Portals ({portalGates.length})</div>
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                      {portalGates.map(gate => (
                        <AssetCard
                          key={gate.id}
                          id={gate.id}
                          name={gate.targetWorldName ? `Portal to ${gate.targetWorldName}` : 'Portal gate'}
                          type="placed"
                          subtitle={gate.variant.replace(/-/g, ' ')}
                          accentColor={selectedObjectId === gate.id ? '#3B82F6' : '#22D3EE'}
                          isInWorld
                          onClick={() => {
                            if (selectedObjectId === gate.id) { selectObject(null); setInspectedObject(null) }
                            else {
                              selectObject(gate.id); setInspectedObject(gate.id)
                            }
                          }}
                          onDelete={() => removePortalGate(gate.id)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {spatialWebObjects.length > 0 && (
                  <>
                    <div className="text-[9px] opacity-70 uppercase tracking-wider font-mono mt-2 mb-0.5">Functional ({spatialWebObjects.length})</div>
                    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCatalog}, minmax(0, 1fr))` }}>
                      {spatialWebObjects.map(object => (
                        <AssetCard
                          key={object.id}
                          id={object.id}
                          name={object.label}
                          type="placed"
                          thumbnailUrl={functionalThumbnail({ type: object.type, visualStyle: object.visualStyle, testMode: object.action?.testMode === true })}
                          subtitle={object.type}
                          accentColor={selectedObjectId === object.id ? '#3B82F6' : (object.accentColor || '#22D3EE')}
                          isInWorld
                          onClick={() => {
                            if (selectedObjectId === object.id) { selectObject(null); setInspectedObject(null) }
                            else {
                              selectObject(object.id); setInspectedObject(object.id)
                            }
                          }}
                          onDelete={() => removeSpatialWebObject(object.id)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {/* ── PAINT STROKES — wizardry tubes/lines drawn in 3-space ── */}
                {paintStrokes.length > 0 && (
                  <div className="text-[9px] text-fuchsia-400/60 uppercase tracking-wider font-mono mt-2 mb-0.5">🪄 Strokes ({paintStrokes.length})</div>
                )}
                {paintStrokes.map(stroke => {
                  const isSelected = selectedObjectId === stroke.id
                  const pointCount = Math.floor(stroke.points.length / 3)
                  return (
                    <div
                      key={stroke.id}
                      className={`rounded-lg border p-2 flex items-center justify-between cursor-pointer transition-all duration-200 ${
                        isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-gray-700/20 hover:border-fuchsia-500/30'
                      }`}
                      style={{ background: isSelected ? undefined : 'rgba(15, 15, 15, 0.8)' }}
                      onClick={() => {
                        if (isSelected) { selectObject(null); setInspectedObject(null) }
                        else {
                          selectObject(stroke.id); setInspectedObject(stroke.id)
                        }
                      }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm">🪄</span>
                        <span className="text-[11px] text-gray-200">{stroke.mode === '3d' ? 'tube' : 'line'}</span>
                        <span className="text-[9px] text-gray-400">{pointCount} pts</span>
                        <div className="w-3 h-3 rounded-full border border-gray-700/30" style={{ backgroundColor: stroke.color }} />
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); playPaintStroke(stroke.id, 4, Boolean(stroke.playbackLoop)) }}
                          className="text-[9px] text-fuchsia-300 hover:text-fuchsia-200 font-mono transition-colors"
                          title="Play back this stroke over 4s"
                        >
                          ▶
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); updatePaintStroke(stroke.id, { playbackLoop: !stroke.playbackLoop }) }}
                          aria-pressed={!!stroke.playbackLoop}
                      className={`rounded border px-1 text-[8px] font-mono uppercase transition-colors ${stroke.playbackLoop ? 'border-fuchsia-300/70 text-fuchsia-100' : 'border-white/10 text-gray-500 hover:text-fuchsia-200'}`}
                          title="Toggle looping playback"
                        >
                          Loop
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); removePaintStroke(stroke.id) }}
                          className="text-gray-500 hover:text-red-400 text-xs"
                        >
                          &#10005;
                        </button>
                      </div>
                    </div>
                  )
                })}

                {/* ── 3D TEXT — extruded shiny words placed in 3-space ── */}
                {text3dObjects.length > 0 && (
                  <div className="text-[9px] text-amber-400/60 uppercase tracking-wider font-mono mt-2 mb-0.5">🔤 Text ({text3dObjects.length})</div>
                )}
                {text3dObjects.map(t3d => {
                  const isSelected = selectedObjectId === t3d.id
                  const preview = t3d.text.replace(/\s+/g, ' ').trim().slice(0, 28) || '(empty)'
                  return (
                    <div
                      key={t3d.id}
                      className={`rounded-lg border p-2 flex items-center justify-between cursor-pointer transition-all duration-200 ${
                        isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-gray-700/20 hover:border-amber-500/30'
                      }`}
                      style={{ background: isSelected ? undefined : 'rgba(15, 15, 15, 0.8)' }}
                      onClick={() => {
                        if (isSelected) { selectObject(null); setInspectedObject(null) }
                        else {
                          selectObject(t3d.id); setInspectedObject(t3d.id)
                        }
                      }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm">🔤</span>
                        <span className="text-[11px] text-gray-200 truncate" title={t3d.text}>{preview}</span>
                        <div className="w-3 h-3 rounded-full border border-gray-700/30 shrink-0" style={{ backgroundColor: t3d.color }} />
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); removeText3dObject(t3d.id) }}
                        className="text-gray-500 hover:text-red-400 text-xs shrink-0"
                      >
                        &#10005;
                      </button>
                    </div>
                  )
                })}

                {worldLights.length > 0 && (
                  <div className="text-[9px] text-yellow-400/60 uppercase tracking-wider font-mono mt-2 mb-0.5">💡 Lights ({worldLights.length})</div>
                )}
                {worldLights.map(light => {
                  const isSelected = selectedObjectId === light.id
                  const emoji = light.type === 'point' ? '💡' : light.type === 'spot' ? '🔦' : light.type === 'directional' ? '☀️' : light.type === 'hemisphere' ? '🌗' : light.type === 'ambient' ? '🌤️' : '🌐'
                  return (
                    <LightTooltipWrap key={light.id} type={light.type} className="relative">
                      <div
                        className={`rounded-lg border p-2 flex items-center justify-between cursor-pointer transition-all duration-200 ${
                          isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-gray-700/20 hover:border-[color-mix(in_srgb,currentColor_30%,transparent)]'
                        }`}
                        style={{ background: isSelected ? undefined : 'rgba(15, 15, 15, 0.8)' }}
                        onClick={() => {
                          if (isSelected) { selectObject(null); setInspectedObject(null) }
                          else {
                            selectObject(light.id); setInspectedObject(light.id)
                          }
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm">{emoji}</span>
                          <span className="text-[11px] text-gray-200">{light.type}</span>
                          <span className="text-[9px] text-gray-400">int {light.intensity.toFixed(1)}</span>
                          <div className="w-3 h-3 rounded-full border border-gray-700/30" style={{ backgroundColor: light.color }} />
                        </div>
                        <button
                          onClick={(e) => { e.stopPropagation(); removeWorldLight(light.id) }}
                          className="text-gray-500 hover:text-red-400 text-xs"
                        >
                          &#10005;
                        </button>
                      </div>
                    </LightTooltipWrap>
                  )
                })}

                {/* ── AGENTS — keep as list rows (agent windows have no thumbnails) ── */}
                {placedAgentWindows.length > 0 && (
                  <div className="text-[9px] text-sky-400/60 uppercase tracking-wider font-mono mt-2 mb-0.5">💻 Agents ({placedAgentWindows.length})</div>
                )}
                {placedAgentWindows.map(win => {
                  const isSelected = selectedObjectId === win.id
                  const agentIcon = win.agentType === 'anorak' ? '💻' : win.agentType === 'anorak-pro' ? '🔮' : win.agentType === 'hermes' ? '☤' : win.agentType === 'openclaw' ? '🦞' : win.agentType === 'merlin' ? '🧙' : win.agentType === 'realtime' ? '🗣️' : win.agentType === 'npc' ? 'NPC' : win.agentType === 'parzival' ? '🧿' : '⚡'
                  const agentColor = win.agentType === 'anorak' ? 'text-sky-400' : win.agentType === 'anorak-pro' ? 'text-teal-400' : win.agentType === 'hermes' ? 'text-rose-400' : win.agentType === 'openclaw' ? 'text-teal-300' : win.agentType === 'merlin' ? 'text-purple-400' : win.agentType === 'realtime' ? 'text-violet-300' : win.agentType === 'npc' ? 'text-orange-300' : win.agentType === 'parzival' ? 'text-violet-400' : 'text-green-400'
                  const agentIconResolved = win.agentType === 'browser' ? 'WWW' : win.agentType === 'codex' ? '⌘' : agentIcon
                  const agentColorResolved = win.agentType === 'browser' ? 'text-orange-400' : win.agentType === 'codex' ? 'text-emerald-400' : agentColor
                  return (
                    <div
                      key={win.id}
                      className={`rounded-lg border p-2 flex items-center justify-between cursor-pointer transition-all duration-200 ${
                        isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-gray-700/20 hover:border-purple-500/30'
                      }`}
                      style={{ background: isSelected ? undefined : 'rgba(15, 15, 15, 0.8)' }}
                      onClick={() => {
                        if (isSelected) { selectObject(null); setInspectedObject(null) }
                        else {
                          selectObject(win.id); setInspectedObject(win.id)
                        }
                      }}
                    >
                      <div>
                        <span className={`text-[10px] font-mono mr-1 ${agentColorResolved}`}>{agentIconResolved}</span>
                        <span className="text-[11px] text-gray-200">{win.label || win.agentType}</span>
                        <span className="text-[9px] text-gray-400 ml-1.5">agent</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); selectObject(win.id); focusAgentWindow(win.id) }}
                          className="text-[9px] text-purple-400 hover:text-purple-300 font-mono transition-colors"
                          title="Focus this window"
                        >
                          focus
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); removeAgentWindow(win.id) }}
                          className="text-gray-500 hover:text-red-400 text-xs"
                        >
                          &#10005;
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>

        ) : mode === 'agents' ? (
          <AgentsTabContent
            enterPlacementMode={enterPlacementMode}
            onCastSpell={castSpell}
            selectObject={selectObject}
            setInspectedObject={setInspectedObject}
            selectedObjectId={selectedObjectId}
            transforms={transforms}
          />

        /* The 'settings' branch was removed when the global Config menu
           absorbed it. See src/components/forge/config/ConfigMenu.tsx. */

        ) : mode === 'media' ? (
          <>
            {!hostedVariant && <KitTileButton className="mb-3 w-full" picture={spellTileSrc('browser')} label="Browser" sub="Place a live web page" onClick={() => castSpell('browser')} />}
            <MediaTab
              cols={colsMedia}
              onRequestDelete={(target, onConfirm) => {
                requestPermanentDelete({
                  itemName: target.name,
                  placedCount: target.placedCount,
                  usageUrl: `${OASIS_BASE}/api/worlds/asset-usage?url=${encodeURIComponent(target.url)}&currentWorldId=${encodeURIComponent(activeWorldId)}&type=media`,
                  onConfirm,
                })
              }}
            />
          </>

        ) : mode === 'music' ? (
          <MusicBody />

        ) : mode === 'video' ? (
          <VideoBody />

        ) : mode === 'conjure' ? previewConjured ? (
          <ModelPreviewPanel
            asset={{
              id: previewConjured.id,
              name: previewConjured.displayName || previewConjured.prompt.slice(0, 40),
              path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : '',
              category: 'props',
              defaultScale: previewConjured.scale ?? 1,
            }}
            onBack={() => {
              setPreviewConjured(null)
              requestAnimationFrame(() => {
                if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
              })
            }}
            onPlace={() => {
              enterPlacementMode({
                type: 'conjured',
                name: (previewConjured.displayName || previewConjured.prompt).slice(0, 24),
                path: previewConjured.glbPath ? `${OASIS_BASE}${previewConjured.glbPath}` : undefined,
                defaultScale: previewConjured.scale ?? 1,
              })
              setPreviewConjured(null)
            }}
            accentColor="#F97316"
            canvasHeight={400}
          />
        ) : (
          <>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] text-gray-500 uppercase tracking-widest font-mono">
                ── Asset Library ({conjuredAssets.length}) ──
              </span>
            </div>

            {conjuredAssets.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                <div className="text-3xl mb-2">&#9878;</div>
                <div className="text-xs">No objects conjured yet</div>
                <div className="text-[10px] mt-1 text-gray-500">Type a spell above and cast it</div>
              </div>
            ) : (
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${colsConjured}, minmax(0, 1fr))` }}>
                {[...conjuredAssets]
                .filter(asset => {
                  // Hide parent assets when a ready child exists (lineage collapse)
                  // e.g. hide base model when rig is ready, hide rig when animate is ready
                  const hasReadyChild = conjuredAssets.some(
                    c => c.sourceAssetId === asset.id && c.status === 'ready'
                  )
                  return !hasReadyChild
                })
                .sort((a, b) => {
                  // In-progress on tippy top, newest first within each group
                  const aActive = !['ready', 'failed'].includes(a.status) ? 1 : 0
                  const bActive = !['ready', 'failed'].includes(b.status) ? 1 : 0
                  if (bActive !== aActive) return bActive - aActive
                  // Within same group: newest first by createdAt
                  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                }).map(asset => (
                  <GalleryItem
                    key={asset.id}
                    asset={asset}
                    onDelete={deleteAsset}
                    onRequestDelete={(id, name) => {
                      requestPermanentDelete({
                        itemName: name,
                        usageUrl: `${OASIS_BASE}/api/worlds/asset-usage?url=${encodeURIComponent(id)}&currentWorldId=${encodeURIComponent(activeWorldId)}&type=conjured`,
                        onConfirm: () => deleteAsset(id),
                      })
                    }}
                    onPreview={(previewAsset) => {
                      savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
                      setPreviewConjured(previewAsset)
                    }}
                    isInWorld={worldConjuredAssetIds.includes(asset.id)}
                    onPlace={(id) => {
                      const a = conjuredAssets.find(c => c.id === id)
                      if (!a || !a.glbPath) return
                      enterPlacementMode({
                        type: 'conjured',
                        name: (a.displayName || a.prompt).slice(0, 24),
                        path: `${OASIS_BASE}${a.glbPath}`,
                        defaultScale: a.scale ?? 1,
                      })
                    }}
                    onTexture={(id) => processAsset(id, 'texture').catch((e: Error) => setError(e.message))}
                    onRemesh={(id, quality) => {
                      const preset = REMESH_PRESETS[quality]
                      processAsset(id, 'remesh', { targetPolycount: preset.polycount, topology: 'quad' }).catch((e: Error) => setError(e.message))
                    }}
                    onRig={(id) => processAsset(id, 'rig').catch((e: Error) => setError(e.message))}
                    onRename={renameAsset}
                    pricing={pricing}
                  />
                ))}
              </div>
            )}
          </>
        ) : previewCrafted ? (
          <CraftedPreviewPanel
            scene={previewCrafted}
            onBack={() => {
              setPreviewCrafted(null)
              requestAnimationFrame(() => {
                if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
              })
            }}
            onPlace={(scene) => {
              if (sceneLibrary.some(entry => entry.id === scene.id)) {
                enterPlacementMode({ type: 'library', sceneId: scene.id, name: scene.name })
              } else {
                enterPlacementMode({ type: 'crafted', sceneId: scene.id, name: scene.name })
              }
              setPreviewCrafted(null)
            }}
            accentColor="#3B82F6"
            canvasHeight={400}
          />
        ) : (
          <>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] text-gray-500 uppercase tracking-widest font-mono">
                ── Crafted Scenes ({craftedScenes.length}) ──
              </span>
            </div>

            {/* Craft conversation history */}
            {craftHistory.length > 0 && (
              <div className="mb-2 space-y-1 max-h-32 overflow-y-auto">
                {craftHistory.map((msg, i) => (
                  <div key={i} className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    msg.role === 'user'
                      ? 'text-blue-300/70 bg-blue-500/5'
                      : 'text-green-300/70 bg-green-500/5'
                  }`}>
                    <span className="text-gray-400">{msg.role === 'user' ? 'you' : 'llm'}:</span> {msg.content}
                  </div>
                ))}
              </div>
            )}

            {craftedScenes.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                <div className="text-3xl mb-2">&#9881;</div>
                <div className="text-xs">No crafted scenes placed here yet</div>
                <div className="text-[10px] mt-1 text-gray-500">Craft a new scene above, or place one from the library below.</div>
              </div>
            ) : (
              <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCrafted}, minmax(0, 1fr))` }}>
                {[...craftedScenes].slice().reverse().map(scene => (
                  <AssetCard
                    key={scene.id}
                    id={scene.id}
                    name={scene.name}
                    type="crafted"
                    thumbnailUrl={scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`}
                    isInWorld
                    accentColor="#3B82F6"
                    subtitle={`${scene.objects.length} primitives`}
                    onClick={() => {
                      savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
                      setPreviewCrafted(scene)
                    }}
                    onDelete={() => removeCraftedScene(scene.id)}
                  />
                ))}
              </div>
            )}

            {/* ─═̷─═̷─ SCENE LIBRARY — The permanent archive ─═̷─═̷─ */}
            {sceneLibrary.length > 0 && (
              <>
                <div className="flex items-center justify-between mt-4 mb-2">
                  <span className="text-[10px] text-gray-500 uppercase tracking-widest font-mono">
                    ── Library ({sceneLibrary.length}) ──
                  </span>
                </div>
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${colsCrafted}, minmax(0, 1fr))` }}>
                  {[...sceneLibrary].slice().reverse().map(scene => {
                    const isInWorld = craftedScenes.some(s => s.id === scene.id)
                    return (
                      <AssetCard
                        key={scene.id}
                        id={scene.id}
                        name={scene.name}
                        type="crafted"
                        thumbnailUrl={scene.thumbnailUrl || `/crafted-thumbs/${scene.id}.jpg`}
                        isInWorld={isInWorld}
                        accentColor="#8B5CF6"
                        subtitle={`${scene.objects.length} primitives`}
                        onClick={() => {
                          savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
                          setPreviewCrafted(scene)
                        }}
                        onDelete={() => {
                          requestPermanentDelete({
                            itemName: scene.name,
                            onConfirm: async () => { await deleteFromLibrary(scene.id) },
                          })
                        }}
                        badges={
                          <button
                            data-card-action="place"
                            onClick={(e) => {
                              e.stopPropagation()
                              enterPlacementMode({ type: 'library', sceneId: scene.id, name: scene.name })
                            }}
                            className="px-1 py-px rounded text-[7px] font-mono bg-emerald-500/15 text-emerald-300/80 border border-emerald-500/25 hover:text-emerald-200 transition-colors"
                            title="Place a copy"
                          >
                            + place
                          </button>
                        }
                      />
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>

      </div>

      <DeleteConfirmModal
        isOpen={!!deleteConfirm}
        itemName={deleteConfirm?.itemName || ''}
        placedCount={deleteConfirm?.placedCount}
        worldCount={deleteConfirm?.worldCount}
        loadingUsage={deleteConfirm?.loadingUsage}
        onConfirm={() => { if (deleteConfirm) void deleteConfirm.onConfirm() }}
        onCancel={() => setDeleteConfirm(null)}
      />

      {/* Assets tab image lightbox — portaled */}
      {assetsLightboxUrl && (
        <MediaLightbox url={assetsLightboxUrl} onClose={() => setAssetsLightboxUrl(null)} />
      )}
    </KitPanel>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AGENTS TAB — 3D agent windows management + placement
// ═══════════════════════════════════════════════════════════════════════════════

// Metadata for saved windows, including kinds the current deploy menu no longer offers.
const AGENT_TYPES = [
  { type: 'browser' as const, label: 'Browser', icon: 'WWW', color: '#f97316', desc: 'Live 3D browser surface with real typing and selection' },
  { type: 'openclaw' as const, label: 'OpenClaw', icon: '🦞', color: '#22d3ee', desc: 'Gateway-native peer — local first, MCP-ready, transport next' },
  { type: 'anorak' as const, label: 'Claude Code', icon: '💻', color: '#38bdf8', desc: 'Claude Code agent — full multi-turn sessions' },
  { type: 'codex' as const, label: 'Codex', icon: '⌘', color: '#10b981', desc: 'OpenAI coding agent — local exec threads inside the Oasis' },
  { type: 'gemini' as const, label: 'Gemini', icon: '✧', color: '#67e8f9', desc: 'Gemini voice window' },
  { type: 'anorak-pro' as const, label: 'Anorak Pro', icon: '🔮', color: '#14b8a6', desc: 'Autonomous dev pipeline — curator, coder, reviewer, tester' },
  { type: 'hermes' as const, label: 'Hermes', icon: '☤', color: '#fb7185', desc: 'Embodied co-builder — remote tool agent inside the Oasis' },
  { type: 'merlin' as const, label: 'Merlin', icon: '🧙', color: '#a855f7', desc: 'World-builder agent — place objects, set sky' },
  { type: 'realtime' as const, label: 'Real-time', icon: '🗣️', color: '#c084fc', desc: 'Live voice through your OpenAI API key' },
  { type: 'npc' as const, label: 'Fire Guardian', icon: 'NPC', color: '#fb923c', desc: 'Quest NPC - realtime voice, gated tools, progression hooks' },
  { type: 'devcraft' as const, label: 'DevCraft', icon: '⚡', color: '#22c55e', desc: 'Mission management + gamification' },
  { type: 'parzival' as const, label: 'Parzival', icon: '🧿', color: '#c084fc', desc: 'Autonomous brain — modes, missions, thought stream' },
] as const

// Retired kinds (Anorak Pro, Parzival: One Oasis, 19 Dec) are drawn by no page, so they are not offered.
const OTHER_WINDOWS = AGENT_TYPES.filter(agent => ['openclaw', 'npc'].includes(agent.type) && !isRetiredAgentWindow({ agentType: agent.type }))

function AgentsTabContent({ enterPlacementMode, onCastSpell, selectObject, setInspectedObject, selectedObjectId, transforms }: {
  enterPlacementMode: (pending: PlacementPending) => void
  onCastSpell: (id: SpellId) => void
  selectObject: (id: string | null) => void
  setInspectedObject: (id: string | null) => void
  selectedObjectId: string | null
  transforms: Record<string, { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }>
}) {
  const placedAgentWindows = useOasisStore(s => s.placedAgentWindows)
  const placedAgentAvatars = useOasisStore(s => s.placedAgentAvatars)
  const removeAgentWindow = useOasisStore(s => s.removeAgentWindow)
  const setAgentWindowAnchorMode = useOasisStore(s => s.setAgentWindowAnchorMode)
  const focusAgentWindow = useOasisStore(s => s.focusAgentWindow)
  const assignAvatarToAgentWindow = useOasisStore(s => s.assignAvatarToAgentWindow)
  const focusedAgentWindowId = useOasisStore(s => s.focusedAgentWindowId)
  const [avatarPickerWindowId, setAvatarPickerWindowId] = useState<string | null>(null)
  const realtimeKey = useFeatureKey(REALTIME_SPELL_ID)
  const village = isLocalOasisPage()

  const activeAvatar = avatarPickerWindowId
    ? placedAgentAvatars.find(entry => entry.linkedWindowId === avatarPickerWindowId) || null
    : null

  return (
    <>
      {/* ░▒▓ DEPLOY NEW AGENT ▓▒░ */}
      <div className="mb-3">
        <span className="text-[10px] text-gray-300 uppercase tracking-widest font-mono">
          ── Deploy Agent ──
        </span>
        <div className="grid grid-cols-3 gap-1.5 mt-2">
          {SUMMON_HARNESSES.map(harness => (
            <KitTileButton key={harness.kind} label={harness.name} picture={spellTileSrc(harness.spellId)}
              sub={harness.kind === 'pi' ? 'Any model · through Pi' : harness.kind === 'gemini' ? 'Gemini models' : undefined}
              title={harness.summary}
              className={village ? undefined : 'opacity-55'}
              onClick={() => onCastSpell(harness.spellId)} />
          ))}
          <KitTileButton label="Real-time" picture={spellTileSrc(REALTIME_SPELL_ID)}
            sub={realtimeKey?.ready === false ? 'Needs an OpenAI API key' : 'Live voice'}
            title={realtimeKey?.line || SPELL_DEFS[REALTIME_SPELL_ID].summary}
            className={realtimeKey?.ready === false ? 'opacity-55' : undefined}
            onClick={() => onCastSpell(REALTIME_SPELL_ID)} />
        </div>
      </div>

      <details className="mb-3">
        <summary className="cursor-pointer text-xs text-gray-300">Other windows</summary>
        <div className="grid grid-cols-3 gap-1.5 mt-2">
          {OTHER_WINDOWS.map(agent => (
            <button
              key={agent.type}
              onClick={() => enterPlacementMode({
                type: 'agent',
                name: agent.label,
                agentType: agent.type,
                ...(agent.type === 'npc' ? { npcId: 'quest-zero-fire-guardian' } : {}),
              })}
              className="rounded-lg border border-gray-700/30 bg-black/40 hover:border-gray-600/50 p-2 text-left transition-all duration-200 group"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-lg group-hover:scale-110 transition-transform">{agent.icon}</span>
                <span className="text-[10px] font-bold" style={{ color: agent.color }}>{agent.label}</span>
              </div>
              <div className="text-[8px] text-gray-500 mt-1 leading-tight">{agent.desc}</div>
            </button>
          ))}
        </div>
      </details>

      {/* ░▒▓ PLACED AGENTS ▓▒░ */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] text-gray-300 uppercase tracking-widest font-mono">
          ── Deployed ({placedAgentWindows.length}) ──
        </span>
      </div>

      {placedAgentWindows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-8 text-gray-400">
          <div className="text-3xl mb-2">💻</div>
          <div className="text-xs">No agents deployed</div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {placedAgentWindows.map(win => {
            const isSelected = selectedObjectId === win.id
            const isFocused = focusedAgentWindowId === win.id
            const agent = AGENT_TYPES.find(a => a.type === win.agentType)
            const accent = agent?.color || '#a78bfa'
            const rendererMeta = getAgentWindowRendererMeta(win.renderMode)
            const assignedAvatar = win.linkedAvatarId
              ? placedAgentAvatars.find(entry => entry.id === win.linkedAvatarId) || null
              : placedAgentAvatars.find(entry => entry.linkedWindowId === win.id) || null
            const avatarTransform = assignedAvatar ? (getLiveObjectTransform(assignedAvatar.id) || transforms[assignedAvatar.id]) : undefined
            const derivedPlacement = assignedAvatar && win.anchorMode && win.anchorMode !== 'detached'
              ? deriveAvatarAnchoredWindowPlacement(win, assignedAvatar, avatarTransform, win.anchorMode, transforms[win.id])
              : null
            const pos = derivedPlacement?.position || transforms[win.id]?.position || win.position
            return (
              <div
                key={win.id}
                className={`rounded-lg border p-2 cursor-pointer transition-all duration-200 ${
                  isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-gray-700/20 hover:border-purple-500/30'
                }`}
                style={{ background: isSelected ? undefined : 'rgba(15, 15, 15, 0.8)' }}
                onClick={() => {
                  if (isSelected) { selectObject(null); setInspectedObject(null) }
                  else {
                    selectObject(win.id); setInspectedObject(win.id)
                  }
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{agent?.icon || '💻'}</span>
                    <div>
                      <span className="text-[11px] font-bold" style={{ color: accent }}>{win.label || agent?.label || win.agentType}</span>
                      {win.sessionId && <span className="text-[8px] text-gray-600 font-mono ml-1.5">{win.sessionId.slice(0, 8)}</span>}
                      <span className="text-[8px] text-gray-500 font-mono ml-1.5">{rendererMeta.shortLabel}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <KitChip
                      pressed={Boolean(assignedAvatar)}
                      onClick={(e) => {
                        e.stopPropagation()
                        setAvatarPickerWindowId(win.id)
                      }}
                      className="!text-[9px] !px-1.5 !py-0.5 font-mono"
                      title="Assign a companion avatar to this agent window"
                    >
                      avatar
                    </KitChip>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        selectObject(win.id)
                        focusAgentWindow(isFocused ? null : win.id)
                      }}
                      className="text-[9px] px-1.5 py-0.5 rounded font-mono border transition-colors hover:bg-purple-500/20"
                      style={{ color: accent, borderColor: `${accent}33` }}
                      title="Focus — fly camera to this window"
                    >
                      {isFocused ? 'unfollow' : 'follow'}
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); removeAgentWindow(win.id) }}
                      className="text-gray-500 hover:text-red-400 text-xs transition-colors"
                      title="Remove from world"
                    >
                      &#10005;
                    </button>
                  </div>
                </div>
                {assignedAvatar && (
                  <div className="mt-1 flex items-center gap-1">
                    {(['detached', 'next-to', 'above'] as const).map(mode => {
                      const isActive = (win.anchorMode || 'detached') === mode
                      return (
                        <KitChip
                          key={mode}
                          pressed={isActive}
                          aria-pressed={isActive}
                          onClick={(e) => {
                            e.stopPropagation()
                            setAgentWindowAnchorMode(win.id, mode)
                          }}
                          className="!text-[8px] !px-1.5 !py-0.5 font-mono"
                          title={mode === 'detached' ? 'Window keeps its own world transform' : mode === 'next-to' ? 'Window rides beside the avatar' : 'Window rides above the avatar'}
                        >
                          {mode}
                        </KitChip>
                      )
                    })}
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1 text-[8px] text-gray-500 font-mono">
                  <span>pos: [{pos.map(v => v.toFixed(1)).join(', ')}]</span>
                  <span>scale: {(() => { const s = transforms[win.id]?.scale; return typeof s === 'number' ? s.toFixed(2) : Array.isArray(s) ? s[0].toFixed(2) : win.scale.toFixed(2) })()}</span>
                  <span>render: {rendererMeta.shortLabel}</span>
                  {assignedAvatar && <span>anchor: {win.anchorMode || 'detached'}</span>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {avatarPickerWindowId && (
        <AvatarGallery
          currentAvatarUrl={activeAvatar?.avatar3dUrl || null}
          onSelect={(avatarUrl) => {
            assignAvatarToAgentWindow(avatarPickerWindowId, avatarUrl)
            setAvatarPickerWindowId(null)
          }}
          onClose={() => setAvatarPickerWindowId(null)}
        />
      )}

    </>
  )
}

// ▓▓▓▓【W̸I̸Z̸A̸R̸D̸】▓▓▓▓ॐ▓▓▓▓【C̸O̸N̸S̸O̸L̸E̸】▓▓▓▓ॐ▓▓▓▓【F̸O̸R̸G̸E̸】▓▓▓▓
