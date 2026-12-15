'use client'
// ░▒▓ MEDIA LIBRARY — the body of the Media spells (Spells > Media: MP3, MP4, JPEG) ▓▒░
// The owner, 27 Nov: the Own spells become Media, one spell per kind, each "a beautiful upload button" and the library
// underneath (no drop area: the button is simpler). JPEG is one list: the pictures spells made and the pictures
// uploaded, no longer two tabs. Hovering an MP3 plays it, a picture opens full screen, a click places it in the world.
// Grown from the Wizard Console's Media tab, which stays as it is. Media the Oasis ships with (public/media-library,
// src/lib/media-library.ts) is listed after your own, with its credit, and cannot be deleted; where this Oasis takes
// no uploads (the deployed one), the upload button is not shown.

import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { useMicTake } from '@/lib/media/use-mic-take'
import { uploadMediaFile } from '@/lib/media/visitor-upload'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useOasisStore } from '../../../../store/oasisStore'
import { AssetCard } from '../../AssetCard'
import { KitButton, kitConfirm } from '@/components/ui-kit'
import {
  buildAudioPlacementPending,
  buildImagePlacementPending,
  buildOwnPicturePlacementPending,
  buildVideoPlacementPending,
} from '../../../../lib/forge/placement-builders'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export type MediaKind = 'audio' | 'video' | 'image'

interface MediaItem { name: string; url: string; type: MediaKind; size: number; createdAt: string; shipped?: boolean; credit?: string; licence?: string }

/** One entry of the library: an upload, or (JPEG) a picture a spell made. */
interface LibraryEntry {
  key: string
  name: string
  url: string
  subtitle: string
  createdAt: number
  uploaded?: boolean
  /** Removes it: an upload's file, or a made picture from the gallery. Shipped media has none. */
  remove?: () => Promise<void>
}

export const MEDIA_KIND_INFO: Record<MediaKind, { title: string; accept: string; noun: string; icon: string }> = {
  audio: { title: 'MP3', accept: 'audio/*', noun: 'sounds', icon: '🎵' },
  video: { title: 'MP4', accept: 'video/*', noun: 'videos', icon: '🎬' },
  image: { title: 'JPEG', accept: 'image/*', noun: 'pictures', icon: '🖼️' },
}

const formatSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[var(--z-dialog)] flex cursor-pointer items-center justify-center bg-black/90" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="max-h-[90vh] max-w-[90vw] rounded-lg shadow-2xl" onClick={event => event.stopPropagation()} />
      <button className="absolute right-4 top-4 cursor-pointer text-3xl text-white/60 hover:text-white" onClick={onClose} aria-label="Close">&times;</button>
    </div>,
    document.body,
  )
}

export function MediaLibraryBody({ kind }: { kind: MediaKind }) {
  // The mic is only asked for when Record is pressed; the hook holds nothing until then (Debugger's useMicTake).
  const mic = useMicTake()
  const phone = useIsMobileOasis()
  // A kept take enters placement like an uploaded sound: the window steps aside once keeping is done.
  const micWas = useRef(mic.state)
  useEffect(() => {
    if (micWas.current === 'keeping' && mic.state === 'idle') window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
    micWas.current = mic.state
  }, [mic.state])
  const info = MEDIA_KIND_INFO[kind]
  const [uploads, setUploads] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploadsOn, setUploadsOn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const generatedImages = useOasisStore(s => s.generatedImages)
  const removeGeneratedImage = useOasisStore(s => s.removeGeneratedImage)
  const enterPlacementMode = useOasisStore(s => s.enterPlacementMode)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const behaviors = useOasisStore(s => s.behaviors)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const addCustomGroundPreset = useOasisStore(s => s.addCustomGroundPreset)
  const enterPaintMode = useOasisStore(s => s.enterPaintMode)

  // A list that did not load says so and tries again, instead of looking empty (the owner, 28 Nov, on the deployed
  // Oasis at an event: "I hit media... there's nothing there"; a refused or dropped request showed as "No songs yet").
  const [listFailed, setListFailed] = useState<string | null>(null)
  const refresh = useCallback(async (attempt = 0): Promise<void> => {
    let failed: string | null = null
    try {
      const res = await fetch(`${OASIS_BASE}/api/media/list`, { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setUploads((data.items as MediaItem[]).filter(item => item.type === kind))
        setUploadsOn(data.uploads !== false)
      } else {
        const why = await res.json().then((b: { error?: string }) => b?.error).catch(() => null)
        failed = why || `The library did not load (${res.status}).`
      }
    } catch { failed = 'The library did not load: no connection.' }
    if (failed && attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)))
      return refresh(attempt + 1)
    }
    setListFailed(failed)
    setLoading(false)
  }, [kind])
  useEffect(() => { void refresh() }, [refresh])

  const upload = useCallback(async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    setError(null)
    try {
      // The deployed Oasis: the doorman keeps a visitor's file (lib/media/visitor-upload.ts; never listed to anyone),
      // so it goes straight to placing, like an entry picked here; one at a time.
      if (process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted') {
        const file = files[0]
        const up = await uploadMediaFile(file, { kind: kind === 'image' ? 'picture' : kind === 'video' ? 'video' : 'sound', worldId: useOasisStore.getState().activeWorldId })
        if (!up.ok) setError(`${file.name}: ${up.line}`)
        else place({ key: up.url, name: file.name, url: up.url, subtitle: '', createdAt: Date.now(), uploaded: true })
        return
      }
      for (const file of Array.from(files)) {
        const form = new FormData()
        form.append('file', file)
        const res = await fetch(`${OASIS_BASE}/api/media/upload`, { method: 'POST', body: form })
        if (!res.ok) setError(`${file.name}: ${(await res.json().catch(() => ({}))).error || `upload failed (${res.status})`}`)
      }
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
      await refresh()
    }
  }, [refresh])

  const placedCount = useCallback((url: string) => {
    let count = placedCatalogAssets.filter(asset => asset.imageUrl === url || asset.videoUrl === url || asset.audioUrl === url).length
    for (const behavior of Object.values(behaviors)) if (behavior?.audioUrl === url) count++
    return count
  }, [placedCatalogAssets, behaviors])

  const entries = useMemo<LibraryEntry[]>(() => {
    const fromUploads = uploads.map((item): LibraryEntry => item.shipped
      ? {
          key: item.url,
          name: item.name,
          url: item.url,
          subtitle: [item.licence, item.credit].filter(Boolean).join(' · ') || 'comes with the Oasis',
          createdAt: 0,
        }
      : {
          key: item.url,
          name: item.name,
          url: item.url,
          subtitle: formatSize(item.size),
          createdAt: Date.parse(item.createdAt) || 0,
          uploaded: true,
          remove: async () => {
            await fetch(`${OASIS_BASE}/api/media/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: item.url }) })
            await refresh()
          },
        })
    const made = kind === 'image'
      ? generatedImages.map(image => ({
          key: image.id,
          name: image.title || image.prompt.slice(0, 40) || 'picture',
          url: image.url,
          subtitle: 'made by a spell',
          createdAt: Date.parse(String(image.createdAt)) || 0,
          remove: async () => { removeGeneratedImage(image.id) },
        }))
      : []
    return [...made, ...fromUploads].sort((a, b) => b.createdAt - a.createdAt)
  }, [uploads, generatedImages, kind, refresh, removeGeneratedImage])

  const place = (entry: LibraryEntry) => {
    const name = entry.name.replace(/\.[^.]+$/, '').slice(0, 40) || info.title
    if (kind === 'image') {
      enterPlacementMode(entry.uploaded || process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'
        ? buildOwnPicturePlacementPending(name, entry.url)
        : buildImagePlacementPending({ name, imageUrl: entry.url }))
    } else if (kind === 'video') {
      enterPlacementMode(buildVideoPlacementPending({ name, videoUrl: entry.url }))
    } else {
      enterPlacementMode(buildAudioPlacementPending({ name: name || 'Loudspeaker', audioUrl: entry.url, defaultScale: 2 }))
    }
    window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
  }

  const remove = async (entry: LibraryEntry) => {
    if (!entry.remove) return
    const inWorld = placedCount(entry.url)
    const ok = await kitConfirm({
      title: `Delete ${entry.name}?`,
      body: inWorld ? `It stands in the world ${inWorld} time${inWorld === 1 ? '' : 's'}; those go dark.` : 'It leaves the library for good.',
      confirm: 'Delete',
      danger: true,
    })
    if (ok) await entry.remove()
  }

  const useAsTile = (entry: LibraryEntry) => {
    const presetId = `custom_media_${entry.url.replace(/[^a-zA-Z0-9]/g, '_').slice(-30)}`
    if (!customGroundPresets.some(preset => preset.id === presetId)) {
      addCustomGroundPreset({ id: presetId, name: entry.name.slice(0, 20), icon: '🎨', color: '#888888', assetName: '', tileRepeat: 8, customTextureUrl: entry.url })
    }
    enterPaintMode(presetId)
    window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
  }

  const cardType = kind === 'image' ? 'media-image' as const : kind === 'video' ? 'media-video' as const : 'media-audio' as const

  return (
    <div className="flex flex-col gap-2" data-media-library={kind}>
      {uploadsOn && kind === 'audio' && !phone ? (
        // Sounds on a desktop: two big buttons side by side, about as tall as wide (Anorak, 1 Dec): upload, or record
        // your mic (Debugger's useMicTake: the take is kept and placed like an uploaded sound).
        <div className="grid grid-cols-2 gap-2" data-media-sound-buttons>
          <KitButton variant="primary" disabled={busy} onClick={() => fileInput.current?.click()} title={`Upload ${info.noun} from this computer`} className="!flex aspect-[5/4] !flex-col !items-center !justify-center gap-1 !text-[13px]">
            <span className="text-[26px] leading-none" aria-hidden>{info.icon}</span>
            {busy ? 'Uploading…' : `Upload ${info.noun}`}
          </KitButton>
          {mic.available.ok ? (
            <KitButton variant={mic.recording ? 'danger' : 'primary'} disabled={mic.state === 'asking' || mic.state === 'keeping'} onClick={mic.recording ? mic.stop : mic.start} title={mic.recording ? 'Stop: the take is kept and you place it like an uploaded sound' : 'Record from your microphone'} className="!flex aspect-[5/4] !flex-col !items-center !justify-center gap-1 !text-[13px]" data-media-record>
              <span className="text-[26px] leading-none" aria-hidden>{mic.recording ? '■' : '●'}</span>
              {mic.recording ? `Stop ${mic.clock}` : mic.state === 'asking' ? 'Allow the mic…' : mic.state === 'keeping' ? 'Keeping…' : 'Record your mic'}
            </KitButton>
          ) : (
            <div className="flex aspect-[5/4] items-center justify-center rounded-md border border-white/10 px-3 text-center text-[11.5px] text-white/60" data-media-record-off>{mic.available.line}</div>
          )}
          <input ref={fileInput} type="file" accept={info.accept} multiple className="hidden" onChange={event => void upload(event.target.files)} />
        </div>
      ) : uploadsOn && (
        <>
          <KitButton variant="primary" disabled={busy} onClick={() => fileInput.current?.click()} title={`Upload ${info.noun} from this computer`}>
            {busy ? 'Uploading…' : `${info.icon} Upload ${info.noun}`}
          </KitButton>
          <input ref={fileInput} type="file" accept={info.accept} multiple className="hidden" onChange={event => void upload(event.target.files)} />
        </>
      )}
      {kind === 'audio' && mic.line && <span className="kit-hint" role="alert">{mic.line}</span>}
      {error && <span className="kit-hint" role="alert">{error}</span>}

      {loading ? (
        <span className="kit-hint">Loading…</span>
      ) : listFailed && entries.length === 0 ? (
        <span className="kit-hint" role="alert">
          {listFailed}{' '}
          <KitButton onClick={() => { setLoading(true); void refresh() }}>Try again</KitButton>
        </span>
      ) : entries.length === 0 ? (
        <span className="kit-hint">No {info.noun} yet.{uploadsOn ? ` Upload some${kind === 'image' ? ', or make one with Text to Pic,' : ''} and they appear here.` : ''}</span>
      ) : (
        <div className={`grid gap-1.5 ${kind === 'audio' && !phone ? 'grid-cols-4' : 'grid-cols-2'}`}>
          {entries.map(entry => {
            const count = placedCount(entry.url)
            return (
              <AssetCard
                key={entry.key}
                id={entry.key}
                name={entry.name}
                type={cardType}
                thumbnailUrl={kind === 'image' ? entry.url : undefined}
                mediaUrl={entry.url}
                isInWorld={count > 0}
                accentColor="#EC4899"
                subtitle={entry.subtitle}
                onClick={() => place(entry)}
                onDelete={entry.remove ? () => void remove(entry) : undefined}
                deleteTitle={`Delete ${entry.name}`}
                onViewFullscreen={kind === 'image' ? () => setLightbox(entry.url) : undefined}
                onUseAsTile={kind === 'image' ? () => useAsTile(entry) : undefined}
                onPlaceWithFrame={kind === 'image' && !entry.uploaded && process.env.NEXT_PUBLIC_OASIS_MODE !== 'hosted' ? () => {
                  enterPlacementMode(buildImagePlacementPending({ name: entry.name.slice(0, 40), imageUrl: entry.url, frameStyle: 'gilded' }))
                  window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
                } : undefined}
                badges={count > 0 ? <span className="font-mono text-[8px] text-sky-400">{count} placed</span> : undefined}
              />
            )
          })}
        </div>
      )}
      {lightbox && <Lightbox url={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  )
}
