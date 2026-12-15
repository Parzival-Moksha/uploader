// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// GENERATE PIC BODY — Text-to-image panel body, shared by:
//   • the Text to Pic spelltab (GeneratePicSpellTab)
// ─═̷─ Hits POST /api/imagine with the prompt as typed. Generated images go into
// the shared oasisStore.generatedImages list so the existing placement, frame,
// and ground-tile pipelines all keep working; the gallery's 3D button places a
// picture as a 4-sided block. The "4-sided building" checkbox left with the
// Text to Pic Building spell on 27 Nov (the owner: "it is the same as Text to Pic"). ─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { useCallback, useEffect, useState } from 'react'
import { useOasisStore } from '../../../../store/oasisStore'
import { PICTURE_MODELS, pictureChoiceLabel } from '../../../../lib/picture-providers'
import { PicturePicker, usePicturePick } from '../../PicturePicker'
import { awardXp } from '../../../../hooks/useXp'
import { deriveImageTitle } from '../../../../lib/conjure/derive-image-title'
import { buildImagePlacementPending } from '../../../../lib/forge/placement-builders'
import { CollapsibleSection, scrollIntoViewOnFocus } from '../SpellTabFrame'
import { KitButton, KitPrice, KitTextField } from '../../../ui-kit'
import { creditsComeBackLine, refreshDemoCredits, useDemoCredits, useDemoCreditsStatus } from '../../../../lib/demo-credits'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

// The models and who pays for each: src/lib/picture-providers.ts; the two menus: components/forge/PicturePicker.tsx.

interface InFlightImage {
  id: string
  prompt: string
  model: string
  startedAt: number
  error?: string
}

export interface GeneratePicBodyProps {
  defaultExpandNew?: boolean
  defaultExpandGallery?: boolean
  /** Optional override for the accent color — defaults to pink. */
  accentColor?: string
}

export function GeneratePicBody({
  defaultExpandNew = true,
  defaultExpandGallery = true,
  accentColor = '#EC4899',
}: GeneratePicBodyProps) {
  const [prompt, setPrompt] = useState('')
  const [chosenModel, setSelectedModel] = useState<string | null>(null)
  const picturePick = usePicturePick()
  // The deployed Oasis (the owner at the event, 28 Nov): only the models it pays for, cheapest first, each with its
  // price in credits on its button; what a cast costs and what is left, before casting.
  const credits = useDemoCredits()
  const creditStatus = useDemoCreditsStatus()
  const demoPrices = credits?.prices.pictures ?? null
  // Until the hosted Oasis knows whether its credits apply, nothing is offered and nothing can be cast (Merge Kid, 14 Dec).
  const pricesPending = !demoPrices && (creditStatus === 'loading' || creditStatus === 'unavailable')
  const offeredModels = demoPrices
    ? PICTURE_MODELS.filter(m => m.provider === 'openrouter' && m.key in demoPrices).sort((a, b) => (demoPrices[a.key] ?? 0) - (demoPrices[b.key] ?? 0))
    : []
  const demoDefaultModel = offeredModels.find(m => m.key === 'riverflow')?.key ?? offeredModels[0]?.key ?? 'riverflow'
  // Only a model named and shown with who pays for it is ever sent: never the route's unnamed default, which could make a
  // paid OpenRouter picture while the menus still said Looking or None set up (Merge Kid, 14 Dec).
  const selectedModel: string | null = demoPrices
    ? (chosenModel && chosenModel in demoPrices ? chosenModel : demoDefaultModel in demoPrices ? demoDefaultModel : null)
    : pricesPending ? null : picturePick.pick.model
  const castPrice = demoPrices && selectedModel ? demoPrices[selectedModel] ?? null : null
  const cannotAfford = credits !== null && castPrice !== null && credits.creditsLeft < castPrice
  // The pictures that come with this Oasis, after your own (the owner: "those eight pictures by default").
  const [shippedPictures, setShippedPictures] = useState<Array<{ url: string; name: string }>>([])
  useEffect(() => {
    let live = true
    fetch(`${OASIS_BASE}/api/media/list`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: { items?: Array<{ url: string; name: string; type: string; shipped?: boolean }> } | null) => {
        if (live && d?.items) setShippedPictures(d.items.filter(i => i.type === 'image' && i.shipped).map(i => ({ url: i.url, name: i.name })))
      })
      .catch(() => {})
    return () => { live = false }
  }, [])
  const [inFlight, setInFlight] = useState<InFlightImage[]>([])
  const [progressNow, setProgressNow] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [expandNew, setExpandNew] = useState(defaultExpandNew)
  const [expandGallery, setExpandGallery] = useState(defaultExpandGallery)

  const generatedImages = useOasisStore(s => s.generatedImages)
  const addGeneratedImage = useOasisStore(s => s.addGeneratedImage)
  const removeGeneratedImage = useOasisStore(s => s.removeGeneratedImage)
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const addCustomGroundPreset = useOasisStore(s => s.addCustomGroundPreset)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)

  useEffect(() => {
    if (inFlight.length === 0) return
    const id = window.setInterval(() => setProgressNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [inFlight.length])

  const handleGenerate = useCallback(async () => {
    const text = prompt.trim()
    if (!text || !selectedModel) return
    const flightId = `flight_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const finalPrompt = text
    setInFlight(prev => [
      ...prev,
      { id: flightId, prompt: text, model: selectedModel, startedAt: Date.now() },
    ])
    setPrompt('')
    setError(null)
    try {
      const res = await fetch(`${OASIS_BASE}/api/imagine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: finalPrompt, model: selectedModel }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Image generation failed' }))
        const msg = data.error || `Error ${res.status}`
        setInFlight(prev => prev.map(f => f.id === flightId ? { ...f, error: msg } : f))
        setError(msg)
        return
      }
      const data = await res.json()
      addGeneratedImage({
        id: data.id,
        prompt: data.prompt || finalPrompt,
        url: data.url,
        tileUrl: data.tileUrl,
        createdAt: data.createdAt,
        title: typeof data.title === 'string' ? data.title : deriveImageTitle(data.prompt || finalPrompt),
      })
      awardXp('GENERATE_IMAGE')
      setInFlight(prev => prev.filter(f => f.id !== flightId))
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed'
      setInFlight(prev => prev.map(f => f.id === flightId ? { ...f, error: msg } : f))
      setError(msg)
    } finally {
      void refreshDemoCredits()
    }
  }, [prompt, selectedModel, addGeneratedImage])

  const handleUseAsTile = useCallback((image: { id: string; prompt: string; tileUrl: string; url: string }) => {
    const presetId = `custom_${image.id}`
    if (!customGroundPresets.some(p => p.id === presetId)) {
      addCustomGroundPreset({
        id: presetId,
        name: image.prompt.slice(0, 20),
        icon: '\u{1F3A8}',
        color: '#888888',
        assetName: '',
        tileRepeat: 8,
        customTextureUrl: image.tileUrl || image.url,
      })
    }
    enterPaintMode(presetId)
  }, [customGroundPresets, addCustomGroundPreset, enterPaintMode])

  const sortedImages = [...generatedImages].reverse()

  return (
    <div className="space-y-2">
      <CollapsibleSection
        label="New Image"
        accentColor={accentColor}
        expanded={expandNew}
        onToggle={() => setExpandNew(e => !e)}
        rightSlot={demoPrices
          ? offeredModels.find(m => m.key === selectedModel)?.label || selectedModel || ''
          : pricesPending ? (creditStatus === 'loading' ? 'Checking prices…' : 'Prices unavailable')
          : selectedModel ? pictureChoiceLabel(selectedModel) : picturePick.info ? 'None set up' : picturePick.failed ? 'Could not check' : 'Looking…'}
      >
        {demoPrices ? (
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Picture model">
            {offeredModels.map(m => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={selectedModel === m.key}
                onClick={() => setSelectedModel(m.key)}
                title={m.desc}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-[10px] font-mono transition-colors"
                style={{
                  border: `1px solid ${selectedModel === m.key ? accentColor : `${accentColor}44`}`,
                  background: selectedModel === m.key ? `${accentColor}33` : 'rgba(0,0,0,0.5)',
                  color: selectedModel === m.key ? '#fff' : '#F9A8D4',
                }}
              >
                {m.label}
                <KitPrice credits={demoPrices[m.key] ?? 0} />
              </button>
            ))}
          </div>
        ) : pricesPending ? (
          <div className="flex items-center gap-2 text-[10px] font-mono" style={{ color: `${accentColor}cc` }} data-picture-prices-pending>
            {creditStatus === 'loading' ? 'Checking picture prices...' : 'Picture prices are unavailable.'}
            {creditStatus === 'unavailable' && (
              <button type="button" className="underline" onClick={() => { void refreshDemoCredits() }}>Try again</button>
            )}
          </div>
        ) : (
          <PicturePicker state={picturePick} accentColor={accentColor} />
        )}

        <KitTextField
          multiline
          rows={3}
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          onFocus={scrollIntoViewOnFocus}
          placeholder="Describe the picture..."
          aria-label="Describe the picture"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[9px] font-mono" style={{ color: `${accentColor}aa` }}>
            {credits && castPrice !== null
              ? (cannotAfford ? creditsComeBackLine(credits) : `This picture: ${castPrice} credits. You have ${credits.creditsLeft}.`)
              : ''}
          </span>
          <KitButton variant="primary" onClick={handleGenerate} disabled={!prompt.trim() || cannotAfford || !selectedModel}>
            {inFlight.length > 0 ? `Imagine (${inFlight.length})` : 'Imagine'}
          </KitButton>
        </div>

        {error && (
          <div className="text-[10px] text-red-400 font-mono">{error}</div>
        )}

        {inFlight.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {inFlight.map(f => {
              const progress = Math.max(4, Math.min(99, ((progressNow - f.startedAt) / 15000) * 100))
              const circumference = 2 * Math.PI * 17
              const dashOffset = circumference * (1 - progress / 100)
              return (
              <div key={f.id} className="rounded-md border border-pink-500/20 bg-black/40 p-2">
                {f.error ? (
                  <div className="flex flex-col items-center text-center">
                    <span className="text-red-400 text-base">{'✕'}</span>
                    <div className="text-[9px] text-red-400 font-mono">{f.error}</div>
                    <button
                      onClick={() => setInFlight(prev => prev.filter(x => x.id !== f.id))}
                      className="mt-1 text-[9px] text-gray-400 hover:text-gray-200 font-mono"
                    >dismiss</button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <div className="relative mb-2 flex h-12 w-12 items-center justify-center">
                      <svg className="absolute inset-0 h-12 w-12 -rotate-90 animate-spin" viewBox="0 0 44 44" aria-hidden="true">
                        <circle cx="22" cy="22" r="17" fill="none" stroke="rgba(236,72,153,0.16)" strokeWidth="4" />
                        <circle
                          cx="22"
                          cy="22"
                          r="17"
                          fill="none"
                          stroke={accentColor}
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                        />
                      </svg>
                      <span className="text-[10px] font-black text-pink-100">{Math.round(progress)}%</span>
                    </div>
                    <span className="text-[10px] text-pink-100 font-mono">Image generating</span>
                    <span className="text-[8px] text-pink-300/80 font-mono">hang on tight</span>
                    <span className="text-[9px] text-pink-300 font-mono line-clamp-2">{f.prompt}</span>
                  </div>
                )}
              </div>
            )})}
          </div>
        )}
      </CollapsibleSection>

      <CollapsibleSection
        label={`Gallery (${generatedImages.length + shippedPictures.length})`}
        accentColor={accentColor}
        expanded={expandGallery}
        onToggle={() => setExpandGallery(e => !e)}
      >
        {generatedImages.length === 0 && shippedPictures.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-gray-400">
            <div className="text-2xl mb-1">{'\u{1F3A8}'}</div>
            <div className="text-xs">No images generated yet</div>
            <div className="text-[10px] mt-1 text-gray-500">Type a prompt and hit Imagine</div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {sortedImages.map(img => {
              const placedCount = placedCatalogAssets.filter(ca => ca.imageUrl === img.url).length
              const isPlaced = placedCount > 0
              const placementName = img.title || img.prompt.slice(0, 24)
              return (
                <div
                  key={img.id}
                  className="group relative rounded-md overflow-hidden border bg-black/40"
                  style={{ borderColor: isPlaced ? `${accentColor}80` : 'rgba(120, 120, 120, 0.3)' }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.title || img.prompt}
                    title={img.prompt}
                    className="w-full aspect-square object-cover"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-black/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-stretch justify-center gap-1 p-2">
                    <button
                      onClick={() => {
                        enterPlacementMode(buildImagePlacementPending({ name: placementName, imageUrl: img.url }))
                        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                      }}
                      className="text-[10px] py-1 rounded font-mono"
                      style={{ background: `${accentColor}33`, color: '#fff', border: `1px solid ${accentColor}55` }}
                    >
                      Place
                    </button>
                    <button
                      onClick={() => {
                        enterPlacementMode(buildImagePlacementPending({ name: placementName, imageUrl: img.url, frameStyle: 'building' }))
                        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                      }}
                      className="text-[10px] py-1 rounded bg-amber-500/20 text-amber-200 border border-amber-500/30 font-mono"
                      title="Place as a 4-sided textured building"
                    >
                      3D
                    </button>
                    <button
                      onClick={() => {
                        handleUseAsTile(img)
                        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                      }}
                      className="text-[10px] py-1 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-mono"
                    >
                      Use as tile
                    </button>
                    <button
                      onClick={() => removeGeneratedImage(img.id)}
                      className="text-[10px] py-1 rounded bg-red-500/10 text-red-300 border border-red-500/20 font-mono"
                    >
                      Delete
                    </button>
                  </div>
                  {img.title && (
                    <div className="absolute left-0 right-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/85 to-transparent pointer-events-none">
                      <div className="text-[9px] text-gray-200 font-mono line-clamp-1">{img.title}</div>
                    </div>
                  )}
                </div>
              )
            })}
            {shippedPictures.map(pic => (
              <div key={pic.url} className="group relative rounded-md overflow-hidden border bg-black/40" style={{ borderColor: 'rgba(120, 120, 120, 0.3)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pic.url} alt={pic.name} title={pic.name} className="w-full aspect-square object-cover" loading="lazy" />
                <div className="absolute inset-0 bg-black/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-stretch justify-center gap-1 p-2">
                  <button
                    onClick={() => {
                      enterPlacementMode(buildImagePlacementPending({ name: pic.name, imageUrl: pic.url }))
                      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                    }}
                    className="text-[10px] py-1 rounded font-mono"
                    style={{ background: `${accentColor}33`, color: '#fff', border: `1px solid ${accentColor}55` }}
                  >
                    Place
                  </button>
                  <button
                    onClick={() => {
                      enterPlacementMode(buildImagePlacementPending({ name: pic.name, imageUrl: pic.url, frameStyle: 'building' }))
                      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                    }}
                    className="text-[10px] py-1 rounded bg-amber-500/20 text-amber-200 border border-amber-500/30 font-mono"
                    title="Place as a 4-sided textured building"
                  >
                    3D
                  </button>
                  <button
                    onClick={() => {
                      handleUseAsTile({ id: `shipped_${pic.url.split('/').pop()}`, prompt: pic.name, tileUrl: pic.url, url: pic.url })
                      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                    }}
                    className="text-[10px] py-1 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-mono"
                  >
                    Use as tile
                  </button>
                </div>
                <div className="absolute left-0 right-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/85 to-transparent pointer-events-none">
                  <div className="text-[9px] text-gray-200 font-mono line-clamp-1">{pic.name}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>
    </div>
  )
}
